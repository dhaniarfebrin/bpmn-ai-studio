import { useEffect } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { t } from '@/i18n';
import { useAppStore } from '@/store/useAppStore';
import { getTemplate } from '@/features/chat/templates';
import { buildFormContext } from '@/lib/forms/formContext';
import { specFromAi } from '@/lib/forms/formSpec';
import { useFormsStore } from '@/features/forms/formsStore';
import {
  BpmnModelerProvider,
  useBpmnModeler,
  type CanvasActions,
} from '@/features/bpmn/BpmnModelerContext';
import { TopBar } from './TopBar';

afterEach(() => {
  cleanup();
  useAppStore.setState({
    assistantBusy: false,
    propertiesPanelCollapsed: true,
    richGraph: null,
    activeFormTaskId: null,
  });
  useFormsStore.setState({ forms: {}, review: null, workspaceOpen: false });
});

// Stands in for the canvas, which registers the file actions.
function Registered({ actions }: { actions: CanvasActions }) {
  const { setCanvasActions } = useBpmnModeler();
  useEffect(() => {
    setCanvasActions(actions);
  }, [setCanvasActions, actions]);
  return null;
}

function mount(overrides: Partial<CanvasActions> = {}) {
  const actions: CanvasActions = {
    openImport: vi.fn(),
    exportBpmn: vi.fn().mockResolvedValue(undefined),
    exportSvg: vi.fn().mockResolvedValue(undefined),
    exportPng: vi.fn().mockResolvedValue(undefined),
    exportFormsZip: vi.fn().mockResolvedValue(undefined),
    requestReset: vi.fn(),
    ...overrides,
  };
  const props = {
    diagramName: 'Untitled diagram',
    feedbackEnabled: true,
    onOpenDiagrams: vi.fn(),
    onOpenSettings: vi.fn(),
    onOpenFeedback: vi.fn(),
  };
  render(
    <BpmnModelerProvider>
      <Registered actions={actions} />
      <TopBar {...props} />
    </BpmnModelerProvider>,
  );
  return { actions, props };
}

describe('TopBar', () => {
  it('opens the Export menu and runs the chosen format', () => {
    const { actions } = mount();
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: t('topbar.export') }));
    fireEvent.click(screen.getByRole('menuitem', { name: t('canvas.exportSvg') }));

    expect(actions.exportSvg).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes the Export menu on Escape', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: t('topbar.export') }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('locks Import while the assistant works', () => {
    useAppStore.setState({ assistantBusy: true });
    const { actions } = mount();
    const button = screen.getByRole('button', { name: t('canvas.import') });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(actions.openImport).not.toHaveBeenCalled();
  });

  it('toggles the properties panel and names the next action', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: t('canvas.showPropertiesPanel') }));
    expect(useAppStore.getState().propertiesPanelCollapsed).toBe(false);
    expect(screen.getByRole('button', { name: t('canvas.hidePropertiesPanel') })).toBeTruthy();
  });

  it('reports whether the properties panel is open on its toggle', () => {
    mount();
    const toggle = screen.getByRole('button', { name: t('canvas.showPropertiesPanel') });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: t('canvas.hidePropertiesPanel') }).getAttribute('aria-pressed')).toBe('true');
  });

  it('links to the docs page in a new tab', () => {
    mount();
    const link = screen.getByRole('link', { name: t('topbar.docs') });
    expect(link.getAttribute('href')).toBe('/docs/');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
  });

  it('hides Feedback without a form link', () => {
    render(
      <BpmnModelerProvider>
        <TopBar
          diagramName="A"
          feedbackEnabled={false}
          onOpenDiagrams={() => {}}
          onOpenSettings={() => {}}
          onOpenFeedback={() => {}}
        />
      </BpmnModelerProvider>,
    );
    expect(screen.queryByRole('button', { name: t('feedback.open') })).toBeNull();
  });
});

describe('TopBar Forms button', () => {
  const graph = getTemplate('leave-request', 'en');
  const ctx = buildFormContext(graph, { lang: 'en' });
  const firstTask = ctx.tasks[0].id;
  const secondTask = ctx.tasks[1].id;

  const formOf = (taskId: string) =>
    specFromAi(
      { taskId, fields: [{ key: 'fullName', kind: 'text', label: 'Full name' }] },
      { newId: () => `id_${taskId}`, contextHash: ctx.hashes[taskId] },
    );

  it('is hidden while the diagram has no User Task', () => {
    mount();
    expect(screen.queryByTestId('forms-button')).toBeNull();
  });

  it('shows without a count while no task has a form, and says what it does', () => {
    useAppStore.setState({ richGraph: graph });
    mount();
    const button = screen.getByTestId('forms-button');
    expect(button.getAttribute('aria-label')).toBe(t('forms.topbar.forms'));
    expect(button.getAttribute('title')).toBe(t('forms.topbar.none'));
    expect(screen.queryByTestId('forms-count')).toBeNull();
  });

  it('counts the tasks that have a form', () => {
    useAppStore.setState({ richGraph: graph });
    useFormsStore.setState({ forms: { [firstTask]: formOf(firstTask) } });
    mount();
    expect(screen.getByTestId('forms-count').textContent).toBe('1');
    expect(screen.getByTestId('forms-button').getAttribute('title')).toBe(
      t('forms.topbar.title', { n: 1, total: ctx.tasks.length }),
    );
  });

  it('sits before Decisions', () => {
    useAppStore.setState({ richGraph: graph });
    mount();
    const forms = screen.getByTestId('forms-button');
    const decisions = screen.getByTestId('decisions-button');
    expect(forms.compareDocumentPosition(decisions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('marks a pending review with a dot', () => {
    useAppStore.setState({ richGraph: graph });
    mount();
    expect(screen.queryByTestId('forms-pending')).toBeNull();
    act(() =>
      useFormsStore.setState({
        review: { order: [firstTask], results: {}, names: {}, failed: [], skipped: [] } as never,
      }),
    );
    expect(screen.getByTestId('forms-pending')).toBeTruthy();
  });

  it('opens the workspace on the first task with a form', () => {
    useAppStore.setState({ richGraph: graph });
    useFormsStore.setState({ forms: { [secondTask]: formOf(secondTask) } });
    mount();
    fireEvent.click(screen.getByTestId('forms-button'));
    expect(useFormsStore.getState().workspaceOpen).toBe(true);
    expect(useAppStore.getState().activeFormTaskId).toBe(secondTask);
  });

  it('opens on the first task when no task has a form', () => {
    useAppStore.setState({ richGraph: graph });
    mount();
    fireEvent.click(screen.getByTestId('forms-button'));
    expect(useFormsStore.getState().workspaceOpen).toBe(true);
    expect(useAppStore.getState().activeFormTaskId).toBe(firstTask);
  });
});
