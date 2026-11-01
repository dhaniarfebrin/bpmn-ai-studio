import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BpmnModelerProvider } from '@/features/bpmn/BpmnModelerContext';
import { getTemplate } from '@/features/chat/templates';
import { useAppStore } from '@/store/useAppStore';
import { buildFormContext } from '@/lib/forms/formContext';
import { mergeForm, type MergeResult } from '@/lib/forms/formMerge';
import { specFromAi, type FormSpec } from '@/lib/forms/formSpec';
import { resetPageState } from '@/lib/workspace';
import { field } from '@/lib/forms/testUtils';

vi.mock('./useCanvasSelection', () => ({
  useCanvasSelection: vi.fn(() => null),
  useSelectTask: () => vi.fn(),
}));
vi.mock('./formsGenerate', async (original) => ({
  ...(await original<typeof import('./formsGenerate')>()),
  startGeneration: vi.fn(async () => {}),
}));
import { useCanvasSelection } from './useCanvasSelection';
import { startGeneration } from './formsGenerate';
import { badgeState } from './useFormBadges';
import { FormTab } from './FormTab';
import { FormsPanel } from './FormsPanel';
import { FormsTabs } from './FormsTabs';
import { ReviewPill } from './ReviewPill';
import { useFormsStore } from './formsStore';
import { useTaskRows, type TaskRow } from './taskRows';

const graph = getTemplate('leave-request', 'en');
const ctx = buildFormContext(graph, { lang: 'en' });

function aiForm(taskId: string, patch: Partial<FormSpec> = {}): FormSpec {
  return {
    ...specFromAi(
      { taskId, fields: [{ key: 'fullName', kind: 'text', label: 'Full name' }] },
      { newId: () => `id_${taskId}`, contextHash: ctx.hashes[taskId] }
    ),
    ...patch,
  };
}

function renderIn(ui: React.ReactElement) {
  return render(<BpmnModelerProvider>{ui}</BpmnModelerProvider>);
}

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  useAppStore.setState({
    locale: 'en',
    richGraph: graph,
    isConfigured: true,
    assistantBusy: false,
    activeFormTaskId: null,
  });
  useFormsStore.setState({
    tab: 'properties',
    workspaceOpen: false,
    gen: null,
    review: null,
    notice: null,
    forms: {},
    snapshotCount: 0,
  });
  vi.mocked(useCanvasSelection).mockReturnValue(null);
});
afterEach(cleanup);

function Rows() {
  const { rows } = useTaskRows();
  return (
    <pre data-testid="rows">
      {JSON.stringify(rows.map((r) => [r.id, r.status, r.progress ?? '', r.fieldCount]))}
    </pre>
  );
}
const rowsOf = () =>
  JSON.parse(screen.getByTestId('rows').textContent!) as [string, string, string, number][];

describe('useTaskRows', () => {
  it('gives each User Task in flow order the status of its form', () => {
    const edited = aiForm('t_review');
    edited.fields = [...edited.fields, { ...field('note'), origin: 'user' }];
    const stale = aiForm('t_hr', { meta: { contextHash: 'old' } });
    useFormsStore.setState({ forms: { t_form: aiForm('t_form'), t_review: edited, t_hr: stale } });
    render(<Rows />);
    expect(rowsOf()).toEqual([
      ['t_form', 'ai', '', 1],
      ['t_review', 'edited', '', 2],
      ['t_hr', 'stale', '', 1],
    ]);
  });

  it('marks the task being written and the ones queued behind it', () => {
    useFormsStore.setState({
      gen: {
        taskIds: ['t_form', 't_review'],
        phase: 'forms',
        tasksTotal: 2,
        tasksDone: 1,
        fieldsDone: 1,
        error: null,
        draft: [{ taskId: 't_form', done: true, fields: [] }],
      },
    });
    render(<Rows />);
    expect(rowsOf().map((r) => [r[0], r[2]])).toEqual([
      ['t_form', 'drafted'],
      ['t_review', 'writing'],
      ['t_hr', ''],
    ]);
  });
});

describe('FormsPanel', () => {
  it('lists the tasks with their status and offers to write the missing forms', () => {
    useFormsStore.setState({ forms: { t_form: aiForm('t_form') } });
    renderIn(<FormsPanel />);
    const rows = screen.getAllByTestId('forms-row');
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining('Fill in leave form'),
      expect.stringContaining('Review request'),
      expect.stringContaining('Approve long leave'),
    ]);
    expect(within(rows[0]).getByText('AI')).toBeTruthy();
    expect(within(rows[1]).getByText('No form')).toBeTruthy();
    expect(screen.getByTestId('forms-generate-all').textContent).toContain('Generate forms (2)');
  });

  it('writes only the missing forms on click, and opens the workspace on the first', async () => {
    useFormsStore.setState({ forms: { t_form: aiForm('t_form') } });
    renderIn(<FormsPanel />);
    await act(async () => fireEvent.click(screen.getByTestId('forms-generate-all')));
    expect(startGeneration).toHaveBeenCalledWith(
      expect.objectContaining({ taskIds: ['t_review', 't_hr'], lang: 'en' })
    );
    expect(useFormsStore.getState().workspaceOpen).toBe(true);
    expect(useAppStore.getState().activeFormTaskId).toBe('t_review');
  });

  it('asks for an AI provider first when none is set up', async () => {
    useAppStore.setState({ isConfigured: false });
    renderIn(<FormsPanel />);
    await act(async () => fireEvent.click(screen.getByTestId('forms-generate-all')));
    expect(startGeneration).not.toHaveBeenCalled();
    expect(
      screen.getByText('Set up an AI provider first.', { selector: '[role="status"]' })
    ).toBeTruthy();
  });

  it('shows a finished draft that waits for review and an error with Try again', () => {
    const merge = mergeForm(undefined, {
      taskId: 't_form',
      fields: [{ key: 'a', kind: 'text', label: 'A' }],
    });
    useFormsStore.setState({
      review: {
        order: ['t_form'],
        results: { t_form: merge },
        names: {},
        failed: [],
        skipped: [],
        issues: [],
      },
    });
    renderIn(<FormsPanel />);
    expect(screen.getByTestId('forms-review-banner')).toBeTruthy();
    expect(screen.getByTestId('forms-generate-all').hasAttribute('disabled')).toBe(true);
    cleanup();
    useFormsStore.setState({
      review: null,
      gen: {
        taskIds: ['t_form'],
        phase: 'forms',
        tasksTotal: 1,
        tasksDone: 0,
        fieldsDone: 0,
        draft: [],
        error: 'boom',
      },
    });
    renderIn(<FormsPanel />);
    expect(screen.getByTestId('forms-error').textContent).toContain('boom');
  });

  it('says there is no User Task when the diagram has none', () => {
    useAppStore.setState({
      richGraph: { ...graph, elements: graph.elements.filter((e) => e.type !== 'bpmn:UserTask') },
    });
    renderIn(<FormsPanel />);
    expect(screen.getByText(/no User Task yet/)).toBeTruthy();
    expect(screen.queryByTestId('forms-generate-all')).toBeNull();
  });
});

describe('FormTab', () => {
  it('shows the list when nothing or something other than a User Task is selected', () => {
    vi.mocked(useCanvasSelection).mockReturnValue({ id: 'start', type: 'bpmn:StartEvent' });
    renderIn(<FormTab />);
    expect(screen.getByTestId('forms-panel')).toBeTruthy();
  });

  it('shows the live preview of the selected User Task', () => {
    useFormsStore.setState({ forms: { t_review: aiForm('t_review') } });
    vi.mocked(useCanvasSelection).mockReturnValue({ id: 't_review', type: 'bpmn:UserTask' });
    renderIn(<FormTab />);
    expect(screen.getByTestId('form-tab').dataset.task).toBe('t_review');
    expect(screen.getByText('Filled by Manager')).toBeTruthy();
    expect(screen.getByTestId('form-preview')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open form' }));
    expect(useFormsStore.getState().workspaceOpen).toBe(true);
    expect(useAppStore.getState().activeFormTaskId).toBe('t_review');
  });

  it('offers to write a task with no form, and warns about a stale one', async () => {
    vi.mocked(useCanvasSelection).mockReturnValue({ id: 't_hr', type: 'bpmn:UserTask' });
    renderIn(<FormTab />);
    expect(screen.getByTestId('form-empty')).toBeTruthy();
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Generate with AI' }))
    );
    expect(startGeneration).toHaveBeenCalledWith(expect.objectContaining({ taskIds: ['t_hr'] }));
    cleanup();
    useFormsStore.setState({ forms: { t_hr: aiForm('t_hr', { meta: { contextHash: 'old' } }) } });
    renderIn(<FormTab />);
    expect(screen.getByText('The process changed since this form was written.')).toBeTruthy();
  });

  it('says so when the selected task is not in the saved diagram yet', () => {
    vi.mocked(useCanvasSelection).mockReturnValue({ id: 'new_task', type: 'bpmn:UserTask' });
    renderIn(<FormTab />);
    expect(screen.getByText(/not in the saved diagram yet/)).toBeTruthy();
  });
});

describe('FormsTabs', () => {
  it('switches the tab and marks the Form tab while a draft is pending', () => {
    renderIn(<FormsTabs />);
    expect(screen.getByRole('tab', { name: 'Properties' }).getAttribute('aria-selected')).toBe(
      'true'
    );
    expect(document.querySelector('.ft-dot')).toBeNull();
    fireEvent.click(screen.getByTestId('forms-tab-form'));
    expect(useFormsStore.getState().tab).toBe('form');
    act(() =>
      useFormsStore.setState({
        gen: {
          taskIds: [],
          phase: 'forms',
          tasksTotal: 0,
          tasksDone: 0,
          fieldsDone: 0,
          draft: [],
          error: null,
        },
      })
    );
    expect(document.querySelector('.ft-dot')).not.toBeNull();
  });
});

describe('ReviewPill', () => {
  const rows = ctx.tasks.map(
    (t) => ({ id: t.id, name: t.name, index: t.index, status: 'none', fieldCount: 0 }) as TaskRow
  );
  const result = (added: number, updated = 0, removed = 0): MergeResult => ({
    ...mergeForm(undefined, { taskId: 't_form', fields: [{ key: 'a', kind: 'text', label: 'A' }] }),
    summary: { added, updated, removed, kept: 0 },
  });

  it('shows how far the model is, with Cancel', () => {
    useFormsStore.setState({
      gen: {
        taskIds: ['t_form', 't_review'],
        phase: 'forms',
        tasksTotal: 2,
        tasksDone: 1,
        fieldsDone: 3,
        draft: [],
        error: null,
      },
    });
    render(<ReviewPill rows={rows} onRetry={vi.fn()} />);
    expect(screen.getByTestId('review-writing').textContent).toContain('Writing forms · 1 of 2');
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
  });

  it('counts what changed, and Apply and Discard act on the review', () => {
    useFormsStore.setState({
      review: {
        order: ['t_form'],
        results: { t_form: result(3, 1, 2) },
        names: { t_form: 'Fill in leave form' },
        failed: [{ taskId: 't_hr', reason: 'invalid' }],
        skipped: [{ taskId: 't_review', reason: 'locked' }],
        issues: [],
      },
    });
    render(<ReviewPill rows={rows} onRetry={vi.fn()} />);
    expect(screen.getByTestId('review-pill').textContent).toContain(
      '3 new · 1 changed · 2 removed'
    );
    expect(screen.getByText('Not written: Approve long leave')).toBeTruthy();
    expect(screen.getByText('Locked, left as is: Review request')).toBeTruthy();
    fireEvent.click(screen.getByTestId('review-discard'));
    expect(useFormsStore.getState().review).toBeNull();
  });

  it('says when the model changed nothing', () => {
    useFormsStore.setState({
      review: {
        order: ['t_form'],
        results: { t_form: result(0) },
        names: {},
        failed: [],
        skipped: [],
        issues: [],
      },
    });
    render(<ReviewPill rows={rows} onRetry={vi.fn()} />);
    expect(screen.getByTestId('review-pill').textContent).toContain('no change');
  });

  it('applies the forms on Apply', () => {
    const merge = mergeForm(undefined, {
      taskId: 't_form',
      fields: [{ key: 'a', kind: 'text', label: 'A' }],
    });
    useFormsStore.setState({
      review: {
        order: ['t_form'],
        results: { t_form: merge },
        names: { t_form: 'Fill in leave form' },
        failed: [],
        skipped: [],
        issues: [],
      },
    });
    render(<ReviewPill rows={rows} onRetry={vi.fn()} />);
    fireEvent.click(screen.getByTestId('review-apply'));
    expect(useFormsStore.getState().review).toBeNull();
    expect(Object.keys(useFormsStore.getState().forms)).toEqual(['t_form']);
  });

  it('shows an error with Try again and renders nothing when idle', () => {
    const onRetry = vi.fn();
    useFormsStore.setState({
      gen: {
        taskIds: ['t_form'],
        phase: 'forms',
        tasksTotal: 1,
        tasksDone: 0,
        fieldsDone: 0,
        draft: [],
        error: 'The key was rejected',
      },
    });
    const { container, rerender } = render(<ReviewPill rows={rows} onRetry={onRetry} />);
    expect(screen.getByTestId('review-error').textContent).toContain('The key was rejected');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
    act(() => useFormsStore.setState({ gen: null }));
    rerender(<ReviewPill rows={rows} onRetry={onRetry} />);
    expect(container.firstChild).toBeNull();
  });
});

describe('badgeState', () => {
  const row = (patch: Partial<TaskRow>): TaskRow => ({
    id: 't',
    name: 'T',
    index: 1,
    status: 'ai',
    fieldCount: 3,
    ...patch,
  });
  it('prefers what is being written, then a problem, then outdated, then who wrote it', () => {
    expect(badgeState(row({ progress: 'writing' }), true)).toBe('writing');
    expect(badgeState(row({ progress: 'drafted' }), false)).toBe('writing');
    expect(badgeState(row({ progress: 'queued' }), false)).toBe('queued');
    expect(badgeState(row({ status: 'none' }), false)).toBeNull();
    expect(badgeState(row({}), true)).toBe('issue');
    expect(badgeState(row({ status: 'stale' }), false)).toBe('stale');
    expect(badgeState(row({ status: 'edited' }), false)).toBe('edited');
    expect(badgeState(row({}), false)).toBe('ai');
  });
});
