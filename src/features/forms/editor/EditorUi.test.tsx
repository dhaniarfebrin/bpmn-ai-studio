import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BpmnModelerProvider } from '@/features/bpmn/BpmnModelerContext';
import { getTemplate } from '@/features/chat/templates';
import { useAppStore } from '@/store/useAppStore';
import { loadForms, saveForm } from '@/lib/forms/formStorage';
import type { FormSpec } from '@/lib/forms/formSpec';
import { field, form } from '@/lib/forms/testUtils';
import { resetPageState } from '@/lib/workspace';

vi.mock('../formsGenerate', async (original) => ({
  ...(await original<typeof import('../formsGenerate')>()),
  startGeneration: vi.fn(async () => {}),
}));
import FormWorkspace from '../FormWorkspace';
import { useFormsStore } from '../formsStore';

const graph = getTemplate('leave-request', 'en');
const TASK = 't_form';

const sample = (): FormSpec =>
  form(
    [
      field('fullName', { label: 'Full name', required: true }),
      field('leaveType', {
        kind: 'select',
        label: 'Leave type',
        options: [
          { value: 'annual', label: 'Annual' },
          { value: 'other', label: 'Other' },
        ],
        defaultValue: 'annual',
      }),
      field('days', { kind: 'number', label: 'Days' }),
    ],
    TASK
  );

function open(spec?: FormSpec) {
  if (spec) saveForm(spec);
  useFormsStore.setState({
    forms: spec ? { [TASK]: spec } : {},
    histories: {},
    selection: [],
    workspaceOpen: true,
    view: 'edit',
  });
  return render(
    <BpmnModelerProvider>
      <FormWorkspace />
    </BpmnModelerProvider>
  );
}
const cards = () => screen.queryAllByTestId('form-field');
const keysOnPaper = () => cards().map((c) => c.getAttribute('data-field-key'));
const stored = () => loadForms().forms[TASK];
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  useAppStore.setState({
    locale: 'en',
    richGraph: graph,
    isConfigured: true,
    assistantBusy: false,
    activeFormTaskId: TASK,
    assistantSheetCollapsed: false,
    selectedFieldId: null,
  });
  useFormsStore.setState({
    gen: null,
    review: null,
    notice: null,
    removed: null,
    snapshotCount: 0,
    showKeys: true,
  });
});
afterEach(cleanup);

describe('a task without a form', () => {
  it('starts blank, adds a field from the palette and undoes it', () => {
    open();
    expect(within(screen.getByTestId('form-paper')).getByTestId('form-empty')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('form-start-blank'));
    expect(screen.getByTestId('form-blank')).toBeInTheDocument();
    expect(stored().fields).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Add Short text' }));
    expect(keysOnPaper()).toEqual(['shortText']);
    expect(stored().fields.map((f) => f.key)).toEqual(['shortText']);
    expect(screen.getByTestId('field-label')).toHaveValue('Short text');

    fireEvent.click(screen.getByTestId('form-undo'));
    expect(keysOnPaper()).toEqual([]);
    expect(stored().fields).toEqual([]);
    fireEvent.click(screen.getByTestId('form-redo'));
    expect(keysOnPaper()).toEqual(['shortText']);
  });

  it('a click on the palette creates the form by itself, a template adds its fields as one step', () => {
    open();
    fireEvent.click(screen.getByTestId('template-dateRange'));
    expect(keysOnPaper()).toEqual(['startDate', 'endDate']);
    expect(stored().fields.map((f) => f.width)).toEqual(['half', 'half']);
    fireEvent.click(screen.getByTestId('form-undo'));
    expect(keysOnPaper()).toEqual([]);
  });
});

describe('the inspector', () => {
  it('shows the form settings with nothing selected and edits them', () => {
    open(sample());
    expect(screen.getByTestId('inspector-settings')).toBeInTheDocument();
    type(screen.getByTestId('settings-title'), 'Leave request');
    expect(stored().title).toBe('Leave request');
    fireEvent.click(screen.getByTestId('settings-lock'));
    expect(stored().meta.locked).toBe(true);
    fireEvent.click(
      within(screen.getByTestId('settings-columns')).getByRole('button', { name: 'Two' })
    );
    expect(stored().columns).toBe(2);
  });

  it('the key follows the label of a field the user made, not the label of an AI field', () => {
    const ai = { ...field('fullName', { label: 'Full name' }), origin: 'ai' as const };
    open(form([ai, field('startDate', { label: 'Start date' })], TASK));
    fireEvent.click(cards()[1]);
    type(screen.getByTestId('field-label'), 'Begins on');
    expect(stored().fields[1].key).toBe('beginsOn');
    fireEvent.click(cards()[0]);
    type(screen.getByTestId('field-label'), 'Applicant name');
    expect(stored().fields[0]).toMatchObject({
      key: 'fullName',
      label: 'Applicant name',
      edited: true,
    });
  });

  it('keeps what is typed while the stored value cannot hold it, and says why', () => {
    open(sample());
    fireEvent.click(cards()[0]);
    const label = screen.getByTestId('field-label') as HTMLInputElement;
    type(label, '');
    expect(label.value).toBe('');
    expect(screen.getByRole('alert')).toHaveTextContent('label cannot be empty');
    expect(stored().fields[0].label).toBe('Full name');
    fireEvent.blur(label);
    expect(label.value).toBe('Full name');

    const key = screen.getByTestId('field-key') as HTMLInputElement;
    type(key, 'Bad key');
    expect(screen.getByRole('alert')).toHaveTextContent('camelCase');
    type(key, 'days');
    expect(screen.getByRole('alert')).toHaveTextContent('already uses this key');
    type(key, 'applicant');
    expect(stored().fields[0].key).toBe('applicant');
  });

  it('warns about an Indonesian key and offers the English one', () => {
    open(form([field('tanggalMulai', { label: 'Tanggal mulai' })], TASK));
    fireEvent.click(cards()[0]);
    const warning = screen.getByTestId('key-warning');
    expect(warning).toHaveTextContent('looks Indonesian');
    fireEvent.click(within(warning).getByRole('button', { name: 'Use startDate' }));
    expect(stored().fields[0].key).toBe('startDate');
    expect(screen.queryByTestId('key-warning')).toBeNull();
  });

  it('edits the options of a choice field and keeps the default pointing at a real option', () => {
    open(sample());
    fireEvent.click(cards()[1]);
    const rows = () => screen.getAllByTestId('option-row');
    expect(rows()).toHaveLength(2);
    // The label of an option moves its value along, and the default follows the value.
    type(within(rows()[0]).getByTestId('option-label'), 'Yearly leave');
    expect(stored().fields[1].options?.[0]).toEqual({
      value: 'yearlyLeave',
      label: 'Yearly leave',
    });
    expect(stored().fields[1].defaultValue).toBe('yearlyLeave');
    fireEvent.click(screen.getByTestId('option-add'));
    expect(rows()).toHaveLength(3);
    // Removing the default option clears the default.
    fireEvent.click(within(rows()[0]).getByRole('button', { name: /^Remove option/ }));
    expect(stored().fields[1].options?.map((o) => o.value)).toEqual(['other', 'option3']);
    expect(stored().fields[1].defaultValue).toBeUndefined();
  });

  it('pastes a list of options', () => {
    open(sample());
    fireEvent.click(cards()[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Paste a list' }));
    type(screen.getByRole('textbox', { name: 'Paste a list' }), 'sick: Sick leave\nUnpaid');
    fireEvent.click(screen.getByRole('button', { name: 'Add these options' }));
    expect(stored().fields[1].options?.map((o) => o.value)).toEqual([
      'annual',
      'other',
      'sick',
      'unpaid',
    ]);
  });

  it('sets rules on the Validation tab and flags a minimum above a maximum on the card', () => {
    open(sample());
    fireEvent.click(cards()[2]);
    fireEvent.click(screen.getByTestId('insp-tab-validation'));
    type(screen.getByTestId('rule-min'), '5');
    type(screen.getByTestId('rule-max'), '1');
    expect(stored().fields[2].rules).toEqual({ min: 5, max: 1 });
    expect(cards()[2]).toHaveAttribute('data-issue', 'error');
    type(screen.getByTestId('rule-max'), '');
    expect(stored().fields[2].rules).toEqual({ min: 5 });
    expect(cards()[2]).not.toHaveAttribute('data-issue');
    type(screen.getByTestId('rule-min'), 'abc');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a number');
  });

  it('tests a pattern against a sample value and refuses a pattern that is not a regex', () => {
    open(form([field('code', { label: 'Code' })], TASK));
    fireEvent.click(cards()[0]);
    fireEvent.click(screen.getByTestId('insp-tab-validation'));
    type(screen.getByTestId('rule-pattern'), '(');
    expect(screen.getByRole('alert')).toHaveTextContent('not a valid pattern');
    expect(stored().fields[0].rules).toBeUndefined();
    type(screen.getByTestId('rule-pattern'), '^[A-Z]{3}$');
    expect(stored().fields[0].rules?.pattern).toBe('^[A-Z]{3}$');
    type(screen.getByRole('textbox', { name: 'Try a value' }), 'abc');
    expect(screen.getByTestId('rule-try-result')).toHaveTextContent('Check the format');
    type(screen.getByRole('textbox', { name: 'Try a value' }), 'ABC');
    expect(screen.getByTestId('rule-try-result')).toHaveTextContent('passes');
  });

  it('builds a show-if rule on the Logic tab that always saves, and removes it', () => {
    open(sample());
    fireEvent.click(cards()[2]);
    fireEvent.click(screen.getByTestId('insp-tab-logic'));
    fireEvent.change(screen.getByTestId('logic-field'), { target: { value: 'leaveType' } });
    expect(stored().fields[2].showIf).toEqual({ field: 'leaveType', op: 'eq', value: 'annual' });
    fireEvent.change(screen.getByTestId('logic-value'), { target: { value: 'other' } });
    expect(stored().fields[2].showIf).toEqual({ field: 'leaveType', op: 'eq', value: 'other' });
    fireEvent.change(screen.getByTestId('logic-op'), { target: { value: 'in' } });
    expect(stored().fields[2].showIf).toEqual({ field: 'leaveType', op: 'in', value: ['annual'] });
    fireEvent.change(screen.getByTestId('logic-op'), { target: { value: 'filled' } });
    expect(stored().fields[2].showIf).toEqual({ field: 'leaveType', op: 'filled' });
    expect(cards()[2]).toHaveAttribute('data-conditional', 'true');
    fireEvent.click(screen.getByTestId('logic-remove'));
    expect(stored().fields[2].showIf).toBeUndefined();
  });

  it('changes the kind of a field and drops what the new kind does not take', () => {
    open(sample());
    fireEvent.click(cards()[1]);
    fireEvent.click(screen.getByTestId('inspector-menu'));
    fireEvent.click(screen.getByTestId('change-type-radio'));
    expect(stored().fields[1]).toMatchObject({ kind: 'radio', key: 'leaveType' });
    expect(stored().fields[1].options).toHaveLength(2);
    fireEvent.click(screen.getByTestId('inspector-menu'));
    fireEvent.click(screen.getByTestId('change-type-text'));
    expect(stored().fields[1].kind).toBe('text');
    expect(stored().fields[1].options).toBeUndefined();
  });
});

describe('the paper', () => {
  it('selects with a click, extends with shift, toggles with ctrl, and changes several fields at once', () => {
    open(sample());
    fireEvent.click(cards()[0]);
    expect(cards()[0]).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(cards()[2], { shiftKey: true });
    expect(screen.getByTestId('inspector-title')).toHaveTextContent('3 fields selected');
    fireEvent.click(cards()[1], { ctrlKey: true });
    expect(screen.getByTestId('inspector-title')).toHaveTextContent('2 fields selected');
    fireEvent.click(within(screen.getByTestId('multi-width')).getByRole('button', { name: '⅓' }));
    expect(stored().fields.map((f) => f.width)).toEqual(['third', undefined, 'third']);
    fireEvent.click(screen.getByTestId('multi-required'));
    // `days` was not required and `fullName` was: the switch showed mixed and turns them all on.
    expect(stored().fields.map((f) => !!f.required)).toEqual([true, false, true]);
    fireEvent.click(screen.getByTestId('multi-delete'));
    expect(keysOnPaper()).toEqual(['leaveType']);
    expect(useFormsStore.getState().removed?.text).toBe('Removed 2 fields');
    fireEvent.click(screen.getByTestId('form-undo'));
    expect(keysOnPaper()).toEqual(['fullName', 'leaveType', 'days']);
  });

  it('duplicates, moves and deletes from the keyboard', () => {
    open(sample());
    fireEvent.click(cards()[0]);
    fireEvent.keyDown(cards()[0], { key: 'd', ctrlKey: true });
    expect(keysOnPaper()).toEqual(['fullName', 'fullName2', 'leaveType', 'days']);
    fireEvent.keyDown(cards()[1], { key: 'ArrowDown', altKey: true });
    expect(keysOnPaper()).toEqual(['fullName', 'leaveType', 'fullName2', 'days']);
    fireEvent.keyDown(cards()[2], { key: 'Delete' });
    expect(keysOnPaper()).toEqual(['fullName', 'leaveType', 'days']);
    expect(screen.getByTestId('inspector-settings')).toBeInTheDocument();
  });

  it('shows what the viewer sees in the Preview view', () => {
    open(sample());
    fireEvent.click(screen.getByTestId('form-view-preview'));
    expect(screen.getByTestId('form-paper')).toContainElement(screen.getByTestId('form-preview'));
    expect(screen.queryByTestId('form-palette')).toBeNull();
    fireEvent.click(screen.getByTestId('form-view-edit'));
    expect(screen.getByTestId('form-palette')).toBeInTheDocument();
  });

  it('is read-only while a draft waits for Apply or the model writes', () => {
    open(sample());
    act(() =>
      useFormsStore.setState({
        review: { order: [], results: {}, names: {}, failed: [], skipped: [], issues: [] },
      })
    );
    expect(screen.queryByTestId('form-canvas')).toBeNull();
    expect(screen.getByRole('button', { name: 'Add Short text' })).toBeDisabled();
    expect(screen.getByTestId('form-undo')).toBeDisabled();
  });
});

describe('the header', () => {
  it('removes the form after a confirmation and offers to bring it back', () => {
    open(sample());
    fireEvent.click(screen.getByTestId('form-menu'));
    fireEvent.click(screen.getByTestId('form-remove'));
    expect(stored()).toBeDefined();
    fireEvent.click(screen.getByTestId('form-remove-confirm'));
    expect(stored()).toBeUndefined();
    expect(useFormsStore.getState().removed?.text).toBe('Form removed');
    act(() => useFormsStore.getState().removed?.undo());
    expect(stored().fields).toHaveLength(3);
  });

  it('hides the keys on the cards from the menu', () => {
    open(sample());
    expect(cards()[0].querySelector('.ff-key')).not.toBeNull();
    fireEvent.click(screen.getByTestId('form-menu'));
    fireEvent.click(screen.getByTestId('form-menu-keys'));
    expect(cards()[0].querySelector('.ff-key')).toBeNull();
  });

  it('folds the Assistant while the workspace is open and brings it back after', () => {
    const view = open(sample());
    expect(useAppStore.getState().assistantSheetCollapsed).toBe(true);
    view.unmount();
    expect(useAppStore.getState().assistantSheetCollapsed).toBe(false);
  });

  it('leaves an Assistant the user had folded as it was', () => {
    useAppStore.setState({ assistantSheetCollapsed: true });
    const view = open(sample());
    view.unmount();
    expect(useAppStore.getState().assistantSheetCollapsed).toBe(true);
  });
});

describe('the palette', () => {
  it('filters by name and by keyword', () => {
    open(sample());
    const search = screen.getByRole('searchbox', { name: 'Search fields' });
    type(search, 'date');
    expect(screen.queryByTestId('palette-date')).toBeInTheDocument();
    expect(screen.queryByTestId('palette-select')).toBeNull();
    type(search, 'nothing like this');
    expect(screen.getByText(/No field matches/)).toBeInTheDocument();
  });

  it('adds a field after the selected one', () => {
    open(sample());
    fireEvent.click(cards()[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Add Date' }));
    expect(keysOnPaper()).toEqual(['fullName', 'date', 'leaveType', 'days']);
  });
});
