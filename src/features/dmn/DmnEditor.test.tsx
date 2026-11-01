import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadDmn, saveDmn } from '@/lib/dmn/dmnStorage';
import { getTemplate } from '@/features/chat/templates';
import { linkDecision } from '@/lib/dmn/decisionLink';
import { resetPageState } from '@/lib/workspace';
import { useAppStore } from '@/store/useAppStore';

const fake = vi.hoisted(() => {
  type Handler = (event: never) => void;
  class FakeModeler {
    static instances: FakeModeler[] = [];
    options: Record<string, unknown>;
    handlers = new Map<string, Handler[]>();
    imported: string[] = [];
    destroyed = false;
    saved = '<definitions id="edited"/>';
    stackHandlers: (() => void)[] = [];
    viewerHandlers = new Map<string, ((event: unknown) => void)[]>();
    deselected: unknown[] = [];
    shapes: Record<string, unknown> = {};
    undone = 0;
    views = [
      { type: 'drd', element: { $type: 'dmn:Definitions', id: 'defs', name: 'Defs' } },
      {
        type: 'decisionTable',
        element: { $type: 'dmn:Decision', id: 'risk', name: 'Risk', decisionLogic: { hitPolicy: 'FIRST', rule: [{}, {}] } },
      },
    ];
    active: (typeof this.views)[number] | undefined;
    drgElement = [{ $type: 'dmn:Decision', id: 'risk', name: 'Risk' }];
    viewer = {
      get: (name: string) => {
        if (name === 'commandStack') return { undo: () => (this.undone += 1), redo: () => {}, canUndo: () => true, canRedo: () => false };
        if (name === 'selection') return { deselect: (element?: unknown) => this.deselected.push(element) };
        if (name === 'elementRegistry') return { get: (id: string) => this.shapes[id] };
        return undefined;
      },
      on: (event: string, cb: (event: unknown) => void) => {
        if (event === 'commandStack.changed') this.stackHandlers.push(cb as () => void);
        this.viewerHandlers.set(event, [...(this.viewerHandlers.get(event) ?? []), cb]);
      },
    };
    constructor(options: Record<string, unknown>) {
      this.options = options;
      FakeModeler.instances.push(this);
    }
    on(event: string, cb: Handler) {
      this.handlers.set(event, [...(this.handlers.get(event) ?? []), cb]);
    }
    emit(event: string, data: unknown = {}) {
      this.handlers.get(event)?.forEach((cb) => cb(data as never));
    }
    async importXML(xml: string) {
      this.imported.push(xml);
      this.emit('viewer.created', { viewer: this.viewer });
      this.active = this.views[0];
      this.emit('views.changed');
      return { warnings: [] };
    }
    async open(view: (typeof this.views)[number]) {
      this.active = view;
      this.emit('views.changed');
    }
    async saveXML() {
      return { xml: this.saved };
    }
    getDefinitions() {
      return { drgElement: this.drgElement };
    }
    getViews() {
      return this.views;
    }
    getActiveView() {
      return this.active;
    }
    getActiveViewer() {
      return this.viewer;
    }
    destroy() {
      this.destroyed = true;
    }
  }
  return { FakeModeler };
});
vi.mock('dmn-js/lib/Modeler', () => ({ default: fake.FakeModeler }));
vi.mock('dmn-js/dist/assets/dmn-js-shared.css', () => ({}));

import DmnEditor from './DmnEditor';
import { useDmnStore } from './dmnStore';

const XML = '<definitions id="d"><decision id="risk" name="Risk"/></definitions>';
const modeler = () => fake.FakeModeler.instances.at(-1)!;

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  fake.FakeModeler.instances.length = 0;
  useAppStore.setState({ richGraph: null });
  useDmnStore.setState(useDmnStore.getInitialState());
  saveDmn(XML, 'none');
  useDmnStore.getState().reload();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const mount = async () => {
  const view = render(<DmnEditor />);
  await waitFor(() => expect(modeler()?.imported.length).toBe(1));
  return view;
};

describe('DmnEditor', () => {
  it('mounts dmn-js in its own host, binds no keyboard, and shows the stored document', async () => {
    const { getByTestId } = await mount();
    const { options } = modeler();
    expect(options.container).toBe(getByTestId('dmn-host'));
    expect(Object.keys(options).filter((key) => /keyboard/i.test(key))).toEqual([]);
    expect(options.common).toBeUndefined();
    expect(modeler().imported[0]).toBe(XML);
    await waitFor(() => expect(getByTestId('dmn-host').dataset.status).toBe('ready'));
  });

  it('gives the camunda package to a Camunda 7 document and nothing to plain DMN', async () => {
    cleanup();
    fake.FakeModeler.instances.length = 0;
    saveDmn(XML, 'c7');
    useDmnStore.getState().reload();
    await mount();
    expect(Object.keys(modeler().options.moddleExtensions as object)).toEqual(['camunda']);
  });

  it('tells the store what can be opened', async () => {
    await mount();
    await waitFor(() => expect(useDmnStore.getState().views).toHaveLength(2));
    expect(useDmnStore.getState().views).toEqual([
      { id: 'drd', type: 'drd', name: 'Defs' },
      { id: 'risk', type: 'decisionTable', name: 'Risk', rules: 2, hitPolicy: 'FIRST' },
    ]);
    expect(useDmnStore.getState().activeId).toBe('drd');
    expect(useDmnStore.getState().api).not.toBeNull();
  });

  it('opens a view on request', async () => {
    await mount();
    await act(async () => useDmnStore.getState().api!.open('risk'));
    expect(useDmnStore.getState().activeId).toBe('risk');
  });

  it('writes a change to storage after a short pause', async () => {
    await mount();
    vi.useFakeTimers();
    act(() => modeler().stackHandlers.forEach((cb) => cb()));
    expect(loadDmn()?.xml).toBe(XML);
    await act(async () => vi.advanceTimersByTimeAsync(600));
    expect(loadDmn()?.xml).toBe('<definitions id="edited"/>');
    expect(useDmnStore.getState().xml).toBe('<definitions id="edited"/>');
  });

  it('writes pending edits before the modeler goes, and destroys it', async () => {
    const { unmount } = await mount();
    act(() => modeler().stackHandlers.forEach((cb) => cb()));
    unmount();
    await waitFor(() => expect(modeler().destroyed).toBe(true));
    expect(loadDmn()?.xml).toBe('<definitions id="edited"/>');
    expect(useDmnStore.getState().api).toBeNull();
  });

  it('destroys the modeler on unmount without edits', async () => {
    const { unmount } = await mount();
    unmount();
    await waitFor(() => expect(modeler().destroyed).toBe(true));
    expect(loadDmn()?.xml).toBe(XML);
  });

  it('shows the document again when it was replaced from outside', async () => {
    await mount();
    act(() => {
      useDmnStore.getState().replaceXml('<definitions id="other"><decision id="risk"/></definitions>', 'none', 'risk');
    });
    await waitFor(() => expect(modeler().imported).toHaveLength(2));
    expect(modeler().imported[1]).toContain('id="other"');
    await waitFor(() => expect(useDmnStore.getState().activeId).toBe('risk'));
  });

  it('does not show the document again after its own save', async () => {
    await mount();
    vi.useFakeTimers();
    act(() => modeler().stackHandlers.forEach((cb) => cb()));
    await act(async () => vi.advanceTimersByTimeAsync(600));
    expect(modeler().imported).toHaveLength(1);
  });

  it('flush writes at once and says what it wrote', async () => {
    await mount();
    act(() => modeler().stackHandlers.forEach((cb) => cb()));
    await expect(useDmnStore.getState().api!.flush()).resolves.toBe('<definitions id="edited"/>');
    await expect(useDmnStore.getState().api!.flush()).resolves.toBeNull();
  });

  it('offers Undo when a decision that a task uses is deleted in the diagram', async () => {
    const base = { ...getTemplate('leave-request', 'en'), target: 'none' as const };
    const task = base.elements.find((e) => e.type === 'bpmn:UserTask')!;
    const converted = { ...base, elements: base.elements.map((e) => (e.id === task.id ? { ...e, type: 'bpmn:BusinessRuleTask' as const, name: 'Check risk' } : e)) };
    const linked = linkDecision(converted, task.id, { decisionId: 'risk' });
    if (!linked.ok) throw new Error('link failed');
    useAppStore.setState({ richGraph: linked.graph });
    await mount();
    await waitFor(() => expect(useDmnStore.getState().views).toHaveLength(2));

    modeler().drgElement = [];
    act(() => modeler().stackHandlers.forEach((cb) => cb()));
    const removed = useDmnStore.getState().removed!;
    expect(removed.text).toContain('Risk');
    removed.undo();
    expect(modeler().undone).toBe(1);
  });

  it('stays quiet when the deleted decision is not used', async () => {
    await mount();
    await waitFor(() => expect(useDmnStore.getState().views).toHaveLength(2));
    modeler().drgElement = [];
    act(() => modeler().stackHandlers.forEach((cb) => cb()));
    expect(useDmnStore.getState().removed).toBeNull();
  });

  it('moves the references with an id that changed, and back when the change is undone', async () => {
    const base = { ...getTemplate('leave-request', 'en'), target: 'none' as const };
    const task = base.elements.find((e) => e.type === 'bpmn:UserTask')!;
    const converted = { ...base, elements: base.elements.map((e) => (e.id === task.id ? { ...e, type: 'bpmn:BusinessRuleTask' as const, name: 'Check risk' } : e)) };
    const linked = linkDecision(converted, task.id, { decisionId: 'risk' });
    if (!linked.ok) throw new Error('link failed');
    useAppStore.setState({ richGraph: linked.graph });
    const reference = { $type: 'dmn:DMNElementReference', href: '#risk' };
    const risk = { $type: 'dmn:Decision', id: 'risk', name: 'Risk' };
    const label = {
      $type: 'dmn:Decision',
      id: 'label',
      name: 'Label',
      informationRequirement: [{ $type: 'dmn:InformationRequirement', requiredDecision: reference }],
    };
    await mount();
    modeler().drgElement = [risk, label];
    await act(async () => useDmnStore.getState().api!.open('risk'));
    // The first change after the import takes note of the ids.
    act(() => modeler().stackHandlers.forEach((cb) => cb()));

    risk.id = 'riskLevel';
    act(() => modeler().stackHandlers.forEach((cb) => cb()));
    expect(reference.href).toBe('#riskLevel');
    // Not a deletion, so no toast although a task uses the decision.
    expect(useDmnStore.getState().removed).toBeNull();

    risk.id = 'risk';
    act(() => modeler().stackHandlers.forEach((cb) => cb()));
    expect(reference.href).toBe('#risk');
    expect(useDmnStore.getState().removed).toBeNull();
  });
});

// What the user picked in dmn-js, as chips: decisions and shapes on the diagram, rows and cells in a table, columns by header click.
describe('DmnEditor selection', () => {
  type Node = Record<string, unknown>;
  function document_() {
    const defs: Node = { $type: 'dmn:Definitions' };
    const risk: Node = { $type: 'dmn:Decision', id: 'risk', name: 'Risk', $parent: defs };
    const table: Node = { $type: 'dmn:DecisionTable', id: 'table', $parent: risk };
    const input: Node = { $type: 'dmn:InputClause', id: 'in1', label: 'Score', $parent: table };
    const output: Node = { $type: 'dmn:OutputClause', id: 'out1', name: 'level', $parent: table };
    const rule1: Node = { $type: 'dmn:DecisionRule', id: 'r1', $parent: table };
    const rule2: Node = { $type: 'dmn:DecisionRule', id: 'r2', $parent: table };
    const cell: Node = { $type: 'dmn:UnaryTests', id: 'c1', text: '< 600', $parent: rule2 };
    Object.assign(table, { input: [input], output: [output], rule: [rule1, rule2] });
    risk.decisionLogic = table;
    return { risk, table, cell, rule1, rule2, drg: [risk] };
  }
  const pick = (event: string, payload: unknown) => act(() => modeler().viewerHandlers.get(event)?.forEach((cb) => cb(payload)));
  const selected = () => useDmnStore.getState().selected;

  async function mountWith() {
    const doc = document_();
    const view = await mount();
    modeler().drgElement = doc.drg as never;
    await waitFor(() => expect(useDmnStore.getState().views).toHaveLength(2));
    return { ...doc, ...view };
  }

  it('a decision picked on the diagram is a chip item, and none picked clears it', async () => {
    const { risk } = await mountWith();
    pick('selection.changed', { newSelection: [{ businessObject: risk }] });
    expect(selected()).toEqual([{ id: 'risk', kind: 'decision', name: 'Risk' }]);
    pick('selection.changed', { newSelection: [] });
    expect(selected()).toEqual([]);
  });

  it('a table cell is its row, with the position of the row', async () => {
    const { cell } = await mountWith();
    pick('selection.changed', { selection: { id: 'c1', businessObject: cell } });
    expect(selected()).toEqual([{ id: 'r2', kind: 'rule', name: '', decisionName: 'Risk', row: 2 }]);
    pick('selection.changed', { selection: undefined });
    expect(selected()).toEqual([]);
  });

  it('the name box of a table stands for the open decision', async () => {
    await mountWith();
    await act(async () => useDmnStore.getState().api!.open('risk'));
    pick('selection.changed', { selection: { id: '__decisionProperties_name' } });
    expect(selected()).toEqual([{ id: 'risk', kind: 'decision', name: 'Risk' }]);
  });

  it('a click on a column header picks that column and marks it; a cell then replaces it', async () => {
    const { getByTestId, cell } = await mountWith();
    const header = document.createElement('th');
    header.dataset.colId = 'in1';
    getByTestId('dmn-host').appendChild(header);
    fireEvent.click(header);
    expect(selected()).toEqual([{ id: 'in1', kind: 'input', name: 'Score', decisionName: 'Risk' }]);
    expect(header.dataset.dmSelected).toBe('true');
    pick('selection.changed', { selection: { id: 'c1', businessObject: cell } });
    expect(selected().map((item) => item.id)).toEqual(['r2']);
    expect(header.dataset.dmSelected).toBeUndefined();
  });

  it('an element that is not an item is not picked', async () => {
    await mountWith();
    pick('selection.changed', { newSelection: [{ businessObject: { $type: 'dmn:KnowledgeSource', id: 'ks' } }, {}] });
    expect(selected()).toEqual([]);
  });

  it('shows a rename in the chip and drops a deleted row', async () => {
    const { risk, table, rule2, cell } = await mountWith();
    pick('selection.changed', { selection: { id: 'c1', businessObject: cell } });
    risk.name = 'Risk level';
    act(() => modeler().stackHandlers.forEach((handler) => handler()));
    expect(selected()[0]).toMatchObject({ id: 'r2', decisionName: 'Risk level' });
    table.rule = (table.rule as Node[]).filter((rule) => rule !== rule2);
    act(() => modeler().stackHandlers.forEach((handler) => handler()));
    expect(selected()).toEqual([]);
  });

  it('another view is another selection', async () => {
    const { risk } = await mountWith();
    pick('selection.changed', { newSelection: [{ businessObject: risk }] });
    await act(async () => useDmnStore.getState().api!.open('risk'));
    expect(selected()).toEqual([]);
  });

  it('a document replaced from outside (an AI change) clears it', async () => {
    const { risk } = await mountWith();
    pick('selection.changed', { newSelection: [{ businessObject: risk }] });
    act(() => {
      useDmnStore.getState().replaceXml('<definitions id="other"><decision id="risk"/></definitions>', 'none', 'risk');
    });
    await waitFor(() => expect(modeler().imported).toHaveLength(2));
    await waitFor(() => expect(selected()).toEqual([]));
  });

  it('deselect takes a drawn item off the diagram, a row off the table, and a column only off the chips', async () => {
    const { risk, cell, getByTestId } = await mountWith();
    modeler().shapes = { risk: { id: 'shape_risk' } };
    pick('selection.changed', { newSelection: [{ businessObject: risk }] });
    act(() => useDmnStore.getState().api!.deselect('risk'));
    expect(modeler().deselected).toEqual([{ id: 'shape_risk' }]);
    expect(selected()).toEqual([]);

    pick('selection.changed', { selection: { id: 'c1', businessObject: cell } });
    act(() => useDmnStore.getState().api!.deselect('r2'));
    expect(modeler().deselected).toEqual([{ id: 'shape_risk' }, undefined]);
    expect(selected()).toEqual([]);

    const header = document.createElement('th');
    header.dataset.colId = 'in1';
    getByTestId('dmn-host').appendChild(header);
    fireEvent.click(header);
    act(() => useDmnStore.getState().api!.deselect('in1'));
    expect(modeler().deselected).toHaveLength(2);
    expect(selected()).toEqual([]);
    expect(header.dataset.dmSelected).toBeUndefined();
  });

  it('closing the workspace forgets the selection', async () => {
    const { risk, unmount } = await mountWith();
    pick('selection.changed', { newSelection: [{ businessObject: risk }] });
    unmount();
    expect(selected()).toEqual([]);
  });
});

describe('rows the AI wrote', () => {
  // A table as dmn-js draws it: no id on the row, the ids of the rule's entries on its cells.
  const drawTable = (host: HTMLElement) => {
    const table = modeler().views[1].element as { decisionLogic: { rule?: unknown[] } };
    table.decisionLogic.rule = [
      { id: 'Rule_a', inputEntry: [{ id: 'in_a' }], outputEntry: [{ id: 'out_a' }] },
      { id: 'Rule_b', inputEntry: [{ id: 'in_b' }], outputEntry: [{ id: 'out_b' }] },
    ];
    host.innerHTML =
      '<table><tbody><tr id="row_a"><td>1</td><td data-element-id="in_a"></td></tr><tr id="row_b"><td>2</td><td data-element-id="in_b"></td></tr></tbody></table>';
    modeler().active = modeler().views[1];
  };
  const marked = (host: HTMLElement) => [...host.querySelectorAll('tr[data-dm-changed]')].map((row) => row.id);

  it('marks the rows of the changed rules, and only those', async () => {
    const { getByTestId } = await mount();
    const host = getByTestId('dmn-host');
    drawTable(host);
    act(() => useDmnStore.getState().setChangedRules(['Rule_b']));
    expect(marked(host)).toEqual(['row_b']);
    act(() => useDmnStore.getState().setChangedRules(['Rule_a', 'Rule_b', 'Rule_gone']));
    expect(marked(host)).toEqual(['row_a', 'row_b']);
    act(() => useDmnStore.getState().setChangedRules([]));
    expect(marked(host)).toEqual([]);
  });

  it('marks them again when the table is drawn, and after a replaced document opens the new decision', async () => {
    const { getByTestId } = await mount();
    const host = getByTestId('dmn-host');
    act(() => useDmnStore.getState().replaceXml('<definitions id="other"><decision id="risk"/></definitions>', 'none', 'risk'));
    act(() => useDmnStore.getState().setChangedRules(['Rule_a']));
    drawTable(host);
    await waitFor(() => expect(modeler().imported).toHaveLength(2));
    act(() => modeler().emit('import.render.complete', { view: modeler().views[1] }));
    expect(marked(host)).toEqual(['row_a']);
  });

  it('ends the marks with the first edit of the user', async () => {
    const { getByTestId } = await mount();
    const host = getByTestId('dmn-host');
    drawTable(host);
    act(() => useDmnStore.getState().setChangedRules(['Rule_a']));
    expect(marked(host)).toEqual(['row_a']);
    act(() => modeler().stackHandlers.forEach((cb) => cb()));
    expect(useDmnStore.getState().changedRules).toEqual([]);
    expect(marked(host)).toEqual([]);
  });

  it('marks nothing on another view', async () => {
    const { getByTestId } = await mount();
    const host = getByTestId('dmn-host');
    drawTable(host);
    modeler().active = modeler().views[0];
    act(() => useDmnStore.getState().setChangedRules(['Rule_a']));
    expect(marked(host)).toEqual([]);
  });
});
