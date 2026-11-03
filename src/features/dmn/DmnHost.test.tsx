import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getTemplate } from '@/features/chat/templates';
import { BpmnModelerProvider } from '@/features/bpmn/BpmnModelerContext';
import { linkDecision } from '@/lib/dmn/decisionLink';
import { loadDmn, pushDmnSnapshot, saveDmn } from '@/lib/dmn/dmnStorage';
import { resetPageState } from '@/lib/workspace';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n';

vi.mock('./DmnEditor', () => ({ default: () => <div data-testid="dmn-editor" /> }));
import { DmnHost } from './DmnHost';
import { useDmnStore, type DmnViewItem } from './dmnStore';

const XML = '<definitions id="d"><decision id="risk" name="Risk"/><decision id="label" name="Label"/></definitions>';
const VIEWS: DmnViewItem[] = [
  { id: 'drd', type: 'drd', name: 'Defs' },
  { id: 'risk', type: 'decisionTable', name: 'Risk', rules: 2, hitPolicy: 'FIRST' },
  { id: 'label', type: 'literalExpression', name: 'Label' },
];

const api = () => ({
  open: vi.fn(),
  undo: vi.fn(),
  redo: vi.fn(),
  flush: vi.fn().mockResolvedValue(null),
  setDecisionId: vi.fn().mockReturnValue(true),
  deselect: vi.fn(),
});

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  useAppStore.setState({ locale: 'en', richGraph: null, assistantSheetCollapsed: false });
  useDmnStore.setState(useDmnStore.getInitialState());
});
afterEach(cleanup);

const mount = () =>
  render(
    <BpmnModelerProvider>
      <DmnHost />
    </BpmnModelerProvider>,
  );

/** The workspace open on stored decisions, with the editor reporting `views` and `activeId`. */
async function openWorkspace(activeId = 'risk', extra: Partial<ReturnType<typeof useDmnStore.getState>> = {}) {
  saveDmn(XML, 'none');
  const view = mount();
  await act(async () => {
    useDmnStore.setState({ workspaceOpen: true, views: VIEWS, activeId, api: api(), ...extra });
  });
  await screen.findByTestId('dmn-workspace');
  return view;
}

describe('the host', () => {
  it('loads the stored decisions on mount and shows no workspace until asked', () => {
    saveDmn(XML, 'c7');
    mount();
    expect(useDmnStore.getState()).toMatchObject({ xml: XML, target: 'c7', count: 2 });
    expect(screen.queryByTestId('dmn-workspace')).toBeNull();
  });

  it('opens the workspace over the canvas and marks the page, then restores it on close', async () => {
    mount();
    await act(async () => useDmnStore.getState().openWorkspace());
    await screen.findByTestId('dmn-workspace');
    expect(document.documentElement.dataset.dmnMode).toBe('true');
    await act(async () => useDmnStore.getState().closeWorkspace());
    expect(screen.queryByTestId('dmn-workspace')).toBeNull();
    expect(document.documentElement.dataset.dmnMode).toBeUndefined();
  });

  it('shows a notice and lets it be dismissed', async () => {
    mount();
    await act(async () => useDmnStore.getState().setNotice({ tone: 'success', text: '2 decisions imported' }));
    expect(screen.getByTestId('dmn-notice').textContent).toContain('2 decisions imported');
    fireEvent.click(screen.getByRole('button', { name: t('common.dismiss') }));
    expect(screen.queryByTestId('dmn-notice')).toBeNull();
  });
});

describe('replace decisions (D4)', () => {
  it('asks, and replaces only on Replace', async () => {
    saveDmn(XML, 'none');
    mount();
    const incoming = '<definitions id="n"><decision id="one"/></definitions>';
    await act(async () =>
      useDmnStore.getState().setPendingImport({ fileName: 'new.dmn', xml: incoming, target: 'none', incoming: 1, current: 2, warnings: [] }),
    );
    const dialog = await screen.findByTestId('dmn-replace-dialog');
    expect(dialog.textContent).toContain('"new.dmn"');
    expect(loadDmn()?.xml).toBe(XML);
    fireEvent.click(within(dialog).getByTestId('dmn-replace-confirm'));
    await waitFor(() => expect(loadDmn()?.xml).toBe(incoming));
    expect(useDmnStore.getState().pendingImport).toBeNull();
  });

  it('keeps the decisions on Cancel', async () => {
    saveDmn(XML, 'none');
    mount();
    await act(async () =>
      useDmnStore.getState().setPendingImport({ fileName: 'new.dmn', xml: '<definitions id="n"/>', target: 'none', incoming: 0, current: 2, warnings: [] }),
    );
    fireEvent.click(within(await screen.findByTestId('dmn-replace-dialog')).getByRole('button', { name: t('common.cancel') }));
    expect(useDmnStore.getState().pendingImport).toBeNull();
    expect(loadDmn()?.xml).toBe(XML);
  });
});

describe('delete all decisions', () => {
  it('lists the item in the picker and asks before deleting', async () => {
    await openWorkspace();
    fireEvent.click(screen.getByTestId('dmn-picker'));
    fireEvent.click(screen.getByTestId('dmn-delete-all'));
    expect(useDmnStore.getState().confirmDelete).toBe(true);
    const dialog = await screen.findByTestId('dmn-delete-dialog');
    expect(loadDmn()?.xml).toBe(XML);
    fireEvent.click(within(dialog).getByTestId('dmn-delete-confirm'));
    await waitFor(() => expect(loadDmn()).toBeNull());
    await waitFor(() => expect(useDmnStore.getState().workspaceOpen).toBe(false));
    expect(useDmnStore.getState()).toMatchObject({ count: 0, confirmDelete: false });
    expect(useDmnStore.getState().removed).not.toBeNull();
    await act(async () => useDmnStore.getState().removed?.undo());
    await waitFor(() => expect(loadDmn()?.xml).toBe(XML));
  });

  it('keeps the decisions on Cancel', async () => {
    saveDmn(XML, 'none');
    mount();
    await act(async () => useDmnStore.getState().setConfirmDelete(true));
    fireEvent.click(within(await screen.findByTestId('dmn-delete-dialog')).getByRole('button', { name: t('common.cancel') }));
    expect(useDmnStore.getState().confirmDelete).toBe(false);
    expect(loadDmn()?.xml).toBe(XML);
  });
});

describe('the workspace', () => {
  it('shows an empty state with the ways to start while there are no decisions', async () => {
    mount();
    await act(async () => useDmnStore.getState().openWorkspace());
    expect(await screen.findByTestId('dmn-empty')).toBeTruthy();
    expect(screen.queryByTestId('dmn-editor')).toBeNull();
    expect((screen.getByTestId('dmn-export') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByTestId('dmn-info')).toBeNull();
  });

  it('starts a decision table from the empty state', async () => {
    mount();
    await act(async () => useDmnStore.getState().openWorkspace());
    fireEvent.click(await screen.findByTestId('dmn-empty-new'));
    await waitFor(() => expect(useDmnStore.getState().count).toBe(1));
    expect(await screen.findByTestId('dmn-editor')).toBeTruthy();
  });

  it('shows the editor, and no empty state, once there is a document', async () => {
    await openWorkspace();
    expect(await screen.findByTestId('dmn-editor')).toBeTruthy();
    expect(screen.queryByTestId('dmn-empty')).toBeNull();
  });

  it('says so, instead of an empty card, when dmn-js cannot open the document', async () => {
    await openWorkspace('risk', { loadError: 'boom' });
    expect(screen.getByTestId('dmn-error').textContent).toContain('boom');
    expect(screen.queryByTestId('dmn-editor')).toBeNull();
  });

  it('folds the Assistant while it is open and unfolds it after', async () => {
    const { unmount } = await openWorkspace();
    expect(useAppStore.getState().assistantSheetCollapsed).toBe(true);
    unmount();
    expect(useAppStore.getState().assistantSheetCollapsed).toBe(false);
  });

  it('leaves the Assistant as the user had it when it was folded already', async () => {
    useAppStore.setState({ assistantSheetCollapsed: true });
    const { unmount } = await openWorkspace();
    unmount();
    expect(useAppStore.getState().assistantSheetCollapsed).toBe(true);
  });

  it('closes on Escape and on Done and Process, but not while typing', async () => {
    await openWorkspace();
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(useDmnStore.getState().workspaceOpen).toBe(true);
    input.remove();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(useDmnStore.getState().workspaceOpen).toBe(false);

    for (const id of ['dmn-done', 'dmn-back']) {
      await act(async () => useDmnStore.setState({ workspaceOpen: true, views: VIEWS, activeId: 'risk', api: api() }));
      fireEvent.click(await screen.findByTestId(id));
      expect(useDmnStore.getState().workspaceOpen, id).toBe(false);
    }
  });

  it('runs undo and redo of the editor from the pills and the keyboard', async () => {
    await openWorkspace('risk', { canUndo: true, canRedo: true });
    const { api: editor } = useDmnStore.getState();
    fireEvent.click(screen.getByTestId('dmn-undo'));
    fireEvent.click(screen.getByTestId('dmn-redo'));
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true, shiftKey: true });
    expect(editor!.undo).toHaveBeenCalledTimes(2);
    expect(editor!.redo).toHaveBeenCalledTimes(2);
  });

  it('disables undo and redo when the editor has nothing to do', async () => {
    await openWorkspace('risk', { canUndo: false, canRedo: false });
    expect((screen.getByTestId('dmn-undo') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('dmn-redo') as HTMLButtonElement).disabled).toBe(true);
  });

  it('switches between the diagram and the last decision', async () => {
    await openWorkspace('risk');
    fireEvent.click(screen.getByTestId('dmn-view-drd'));
    expect(useDmnStore.getState().api!.open).toHaveBeenCalledWith('drd');
    await act(async () => useDmnStore.setState({ activeId: 'drd' }));
    fireEvent.click(screen.getByTestId('dmn-view-decision'));
    expect(useDmnStore.getState().api!.open).toHaveBeenLastCalledWith('risk');
  });

  it('lists the decisions in the picker, opens one, and offers a new table', async () => {
    await openWorkspace('risk');
    fireEvent.click(screen.getByTestId('dmn-picker'));
    const list = screen.getByRole('listbox', { name: t('dmn.ws.pick') });
    expect(within(list).getByText('Risk')).toBeTruthy();
    expect(within(list).getByText(`2 rules · FIRST`)).toBeTruthy();
    fireEvent.click(within(list).getByText('Label'));
    expect(useDmnStore.getState().api!.open).toHaveBeenCalledWith('label');
    // A real document to add to (the one above only stands in for the stored one).
    saveDmn(readFileSync(path.resolve(__dirname, '../../lib/fixtures/dmn/full.dmn'), 'utf8'), 'none');
    fireEvent.click(screen.getByTestId('dmn-picker'));
    fireEvent.click(screen.getByTestId('dmn-new'));
    await waitFor(() => expect(useDmnStore.getState().count).toBe(3));
  });

  it('offers Undo AI change only when a snapshot exists', async () => {
    await openWorkspace();
    expect(screen.queryByTestId('dmn-undo-ai')).toBeNull();
    saveDmn('<definitions id="e"><decision id="x"/></definitions>', 'none');
    pushDmnSnapshot('before AI');
    await act(async () => useDmnStore.getState().reload());
    expect(screen.getByTestId('dmn-undo-ai')).toBeTruthy();
  });

  it('warns once when changes could not be saved', async () => {
    await openWorkspace('risk', { saveFailed: true });
    expect(screen.getByTestId('dmn-save-failed')).toBeTruthy();
  });
});

describe('the info card', () => {
  const withTask = (target: 'none' | 'c7' = 'none') => {
    const base = { ...getTemplate('leave-request', 'en'), target };
    const task = base.elements.find((e) => e.type === 'bpmn:UserTask')!;
    const converted = {
      ...base,
      elements: base.elements.map((e) => (e.id === task.id ? { ...e, type: 'bpmn:BusinessRuleTask' as const, name: 'Check risk' } : e)),
    };
    const linked = linkDecision(converted, task.id, { decisionId: 'risk' });
    if (!linked.ok) throw new Error('link failed');
    useAppStore.setState({ richGraph: linked.graph });
  };

  it('shows the diagram overview with the decisions, each opening its table', async () => {
    await openWorkspace('drd');
    const card = screen.getByTestId('dmn-info');
    fireEvent.click(within(card).getByRole('button', { name: /Risk/ }));
    expect(useDmnStore.getState().api!.open).toHaveBeenCalledWith('risk');
  });

  it('shows the open decision: type, hit policy, rules, engine and id', async () => {
    await openWorkspace('risk');
    const card = screen.getByTestId('dmn-info');
    expect(card.textContent).toContain('FIRST');
    expect(card.textContent).toContain(t('target.none'));
    expect(screen.getByTestId('dmn-id').textContent).toBe('risk');
    expect(screen.getByTestId('dmn-used-by').textContent).toContain(t('dmn.info.noProcess'));
  });

  it('lists the Business Rule Tasks that use the decision', async () => {
    withTask();
    await openWorkspace('risk');
    expect(screen.getByTestId('dmn-used-by').textContent).toContain('Check risk');
  });

  it('lists a link to a decision that is not there as an issue, in the card and the chip', async () => {
    withTask();
    await openWorkspace('label');
    // The task links to `risk`, which this document does not offer as a view.
    await act(async () => useDmnStore.setState({ views: VIEWS.filter((v) => v.id !== 'risk') }));
    expect(screen.getByTestId('dmn-issues').textContent).toContain('Check risk');
    expect(screen.getByTestId('dmn-issues-chip')).toBeTruthy();
  });

  it('lists what the checks of the decisions find, with errors first, once the document settles', async () => {
    // An input cell that FEEL cannot read, in a document stored for Camunda 7 (no history time to live).
    const broken = readFileSync(path.resolve(__dirname, '../../lib/fixtures/dmn/c7.dmn'), 'utf8').replace(
      /(<(?:\w+:)?inputEntry[^>]*>\s*<(?:\w+:)?text>)[^<]*/,
      '$1> > >',
    );
    saveDmn(broken, 'c7');
    mount();
    await act(async () => {
      useDmnStore.getState().reload();
      useDmnStore.setState({ workspaceOpen: true, views: VIEWS, activeId: 'risk', api: api() });
    });
    const card = await screen.findByTestId('dmn-issues');
    await waitFor(() => expect(card.textContent).toContain('history time to live'));
    expect(card.querySelector('li')?.getAttribute('data-severity')).toBe('error');
    expect(card.textContent).not.toContain(t('dmn.info.noIssues'));
    expect(screen.getByTestId('dmn-issues-chip')).toBeTruthy();
  });

  it('changes the id at once when no task uses the decision', async () => {
    await openWorkspace('label');
    fireEvent.click(screen.getByTestId('dmn-id-edit'));
    fireEvent.change(screen.getByTestId('dmn-id-input'), { target: { value: 'labelText' } });
    fireEvent.keyDown(screen.getByTestId('dmn-id-input'), { key: 'Enter' });
    expect(useDmnStore.getState().api!.setDecisionId).toHaveBeenCalledWith('labelText');
    expect(screen.queryByTestId('dmn-id-confirm')).toBeNull();
  });

  it('asks first when a task uses the decision, and changes nothing until yes', async () => {
    withTask();
    await openWorkspace('risk');
    fireEvent.click(screen.getByTestId('dmn-id-edit'));
    fireEvent.change(screen.getByTestId('dmn-id-input'), { target: { value: 'riskLevel' } });
    fireEvent.keyDown(screen.getByTestId('dmn-id-input'), { key: 'Enter' });
    const confirm = screen.getByTestId('dmn-id-confirm');
    expect(confirm.textContent).toContain('Check risk');
    expect(useDmnStore.getState().api!.setDecisionId).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('dmn-id-confirm-yes'));
    expect(useDmnStore.getState().api!.setDecisionId).toHaveBeenCalledWith('riskLevel');
  });

  it('refuses an id that is not a name, or that another element has', async () => {
    await openWorkspace('risk');
    fireEvent.click(screen.getByTestId('dmn-id-edit'));
    const input = screen.getByTestId('dmn-id-input');
    fireEvent.change(input, { target: { value: 'two words' } });
    expect(screen.getByRole('alert').textContent).toBe(t('dmn.info.idInvalid'));
    fireEvent.change(input, { target: { value: 'label' } });
    expect(screen.getByRole('alert').textContent).toBe(t('dmn.info.idTaken'));
    expect((screen.getByTestId('dmn-id-save') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(useDmnStore.getState().api!.setDecisionId).not.toHaveBeenCalled();
  });

  it('puts the field back on Escape without leaving the workspace', async () => {
    await openWorkspace('risk');
    fireEvent.click(screen.getByTestId('dmn-id-edit'));
    fireEvent.keyDown(screen.getByTestId('dmn-id-input'), { key: 'Escape' });
    expect(screen.getByTestId('dmn-id').textContent).toBe('risk');
    expect(useDmnStore.getState().workspaceOpen).toBe(true);
  });
});

describe('the offer card', () => {
  const offer = (run = vi.fn()) => ({ steps: [{ name: 'Credit risk' }, { name: 'Fee tier' }], run });

  it('names the decisions, runs the retry on Create, and goes', async () => {
    const run = vi.fn();
    mount();
    expect(screen.queryByTestId('dmn-offer')).toBeNull();
    await act(async () => useDmnStore.getState().setOffer(offer(run)));
    const card = screen.getByTestId('dmn-offer');
    expect(card.textContent).toContain('Create decision tables for 2 Business Rule Tasks');
    expect(card.textContent).toContain('Credit risk, Fee tier');
    fireEvent.click(within(card).getByRole('button', { name: 'Create' }));
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('says "a decision table" for one task, and can be dismissed', async () => {
    mount();
    await act(async () => useDmnStore.getState().setOffer({ steps: [{ name: 'Credit risk' }], run: vi.fn() }));
    expect(screen.getByTestId('dmn-offer').textContent).toContain('Create a decision table for 1 Business Rule Task');
    fireEvent.click(within(screen.getByTestId('dmn-offer')).getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByTestId('dmn-offer')).toBeNull();
    expect(useDmnStore.getState().offer).toBeNull();
  });

  it('reads in Indonesian', async () => {
    useAppStore.setState({ locale: 'id' });
    mount();
    await act(async () => useDmnStore.getState().setOffer(offer()));
    expect(screen.getByTestId('dmn-offer').textContent).toContain('Buat tabel keputusan untuk 2 Business Rule Task');
    expect(within(screen.getByTestId('dmn-offer')).getByRole('button', { name: 'Buat' })).toBeTruthy();
  });
});
