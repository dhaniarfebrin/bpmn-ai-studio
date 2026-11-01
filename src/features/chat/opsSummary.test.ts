import { afterEach, describe, expect, it } from 'vitest';
import { t } from '@/i18n';
import { useAppStore } from '@/store/useAppStore';
import type { GraphOp } from '@/lib/graphDiff';
import type { RichGraph, RichGraphElement } from '@/lib/richGraphSchema';
import { kindLabel } from '@/lib/friendlyMessages';
import { PLACEHOLDER } from '@/lib/enginePlaceholders';
import { changedSummary, describeChanges, describeOps, newDiagramReview, summarizeOps } from './opsSummary';

function graph(overrides: Partial<RichGraph> = {}): RichGraph {
  return {
    version: 1,
    description: '',
    meta: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', originalPrompt: '', editHistory: [] },
    process: { id: 'process_1', name: 'Process', kind: 'process' },
    elements: [],
    flows: [],
    ...overrides,
  };
}

const task = (id: string): RichGraphElement => ({ id, type: 'bpmn:Task', name: id });
const createOp = (id: string): GraphOp => ({ kind: 'create-element', element: task(id) });

afterEach(() => useAppStore.setState({ locale: 'en' }));

describe('summarizeOps', () => {
  it('counts elements and flows', () => {
    const ops: GraphOp[] = [
      createOp('task_a'),
      { kind: 'create-flow', flow: { id: 'flow_1', from: 'task_a', to: 'task_b', kind: 'sequence' } },
    ];
    expect(summarizeOps(ops)).toBe(`${t('ops.added', { n: 1 })}, ${t('ops.flowChanges', { n: 1 })}`);
  });

  it('reports metadata-only changes', () => {
    expect(summarizeOps([])).toBe(t('ops.metadataOnly'));
  });
});

describe('describeOps', () => {
  it('names a lane added outside GraphOp', () => {
    const prev = graph();
    const next = graph({ lanes: [{ id: 'lane_legal', name: 'Legal', order: 0 }] });
    expect(describeOps(prev, next, [])).toContain(t('ops.addedLane', { name: 'Legal' }));
  });

  it('falls back to the id for unnamed pools and lanes', () => {
    const unnamed = graph({
      pools: [{ id: 'pool_a', name: '' }],
      lanes: [{ id: 'lane_a', name: '', order: 0, poolId: 'pool_a' }],
    });
    const named = graph({
      pools: [{ id: 'pool_a', name: '' }],
      lanes: [{ id: 'lane_a', name: 'Legal', order: 0, poolId: 'pool_a' }],
    });
    expect(describeOps(graph(), unnamed, [])).toEqual([
      t('ops.addedPool', { name: 'pool_a' }),
      t('ops.addedLane', { name: 'lane_a' }),
    ]);
    expect(describeOps(unnamed, graph(), [])).toEqual([
      t('ops.removedPool', { name: 'pool_a' }),
      t('ops.removedLane', { name: 'lane_a' }),
    ]);
    expect(describeOps(unnamed, named, [])).toEqual([
      t('ops.renamedLane', { from: 'lane_a', to: 'Legal' }),
    ]);
  });

  it('uses plain kinds and names for elements and connections', () => {
    const review: RichGraphElement = { id: 'task_r', type: 'bpmn:UserTask', name: 'Review' };
    const notify: RichGraphElement = { id: 'task_n', type: 'bpmn:Task', name: 'Notify Legal' };
    const flow = { id: 'flow_1', from: 'task_r', to: 'task_n', kind: 'sequence' as const };
    const prev = graph({ elements: [review] });
    const next = graph({ elements: [review, notify], flows: [flow] });
    expect(
      describeOps(prev, next, [
        { kind: 'create-element', element: notify },
        { kind: 'create-flow', flow },
      ]),
    ).toEqual([
      t('ops.addedItem', { what: `${t('kind.step')} "Notify Legal"` }),
      t('ops.addedItem', {
        what: t('ops.connection', { from: '"Review"', to: '"Notify Legal"' }),
      }),
    ]);
  });

  it('caps the list and counts the rest', () => {
    const ids = Array.from({ length: 10 }, (_, i) => `task_${i}`);
    const next = graph({ elements: ids.map(task) });
    const details = describeOps(graph(), next, ids.map(createOp));
    expect(details).toHaveLength(9);
    expect(details[8]).toBe(t('ops.more', { n: 2 }));
  });
});

describe('Indonesian', () => {
  it('describes a lane and a step in Indonesian', () => {
    useAppStore.setState({ locale: 'id' });
    const next = graph({ lanes: [{ id: 'lane_legal', name: 'Legal', order: 0 }] });
    expect(describeOps(graph(), next, [])).toEqual(['Menambah lane "Legal"']);
    expect(summarizeOps([])).toBe('hanya perubahan metadata');
  });
});

describe('describeChanges', () => {
  it('tags each change with its kind', () => {
    const prev = graph({ elements: [task('old'), task('keep')] });
    const next = graph({ elements: [task('new'), { ...task('keep'), name: 'Kept' }] });
    const ops: GraphOp[] = [
      createOp('new'),
      { kind: 'remove-element', id: 'old' },
      { kind: 'update-element', id: 'keep', patch: { name: 'Kept' } },
    ];
    expect(describeChanges(prev, next, ops, false).map((item) => item.kind)).toEqual(['added', 'removed', 'renamed']);
  });

  it('falls back to a generic line for a container-only change, and to nothing otherwise', () => {
    expect(describeChanges(graph(), graph(), [], true)).toEqual([{ kind: 'other', text: 'Pool or lane layout' }]);
    expect(describeChanges(graph(), graph(), [], false)).toEqual([]);
  });

  it('keeps every item; the cap belongs to describeOps', () => {
    const ops = Array.from({ length: 12 }, (_, i) => createOp(`t${i}`));
    const next = graph({ elements: ops.map((op) => (op.kind === 'create-element' ? op.element : task('x'))) });
    expect(describeChanges(graph(), next, ops, false)).toHaveLength(12);
    expect(describeOps(graph(), next, ops)).toHaveLength(9);
  });
});

describe('execution content review line', () => {
  const REVIEW = (what: string) => t('ops.executionReview', { what });
  const script: RichGraphElement = { id: 's1', type: 'bpmn:ScriptTask', name: 'Calc', script: 'x = 1', scriptFormat: 'javascript' };
  const c7 = (overrides: Partial<RichGraph> = {}) => graph({ target: 'c7', ...overrides });
  const texts = (prev: RichGraph, next: RichGraph, ops: GraphOp[]) =>
    describeChanges(prev, next, ops, false).map((item) => item.text);
  const label = (element: RichGraphElement) => `${kindLabel(element.type)} "${element.name}"`;
  const reviews = (lines: string[]) => lines.filter((line) => line.startsWith(REVIEW('').slice(0, 20)));

  it('flags a script the AI adds on a Camunda diagram, as the first line', () => {
    const lines = texts(c7(), c7({ elements: [script] }), [{ kind: 'create-element', element: script }]);
    expect(lines).toEqual([REVIEW(label(script)), t('ops.addedItem', { what: label(script) })]);
  });

  it('flags a changed script and a changed flow condition, not an unchanged one', () => {
    const before = c7({ elements: [script, task('a'), task('b')], flows: [{ id: 'f1', from: 'a', to: 'b', kind: 'sequence', condition: '${x}' }] });
    const edited = c7({
      elements: [{ ...script, script: 'x = 2' }, task('a'), task('b')],
      flows: [{ id: 'f1', from: 'a', to: 'b', kind: 'sequence', condition: '${y}' }],
    });
    const ops: GraphOp[] = [
      { kind: 'update-element', id: 's1', patch: { script: 'x = 2' } },
      { kind: 'update-flow', id: 'f1', patch: { condition: '${y}' } },
    ];
    const lines = texts(before, edited, ops);
    // One line names both.
    expect(reviews(lines)).toHaveLength(1);
    expect(lines[0]).toContain('Calc');
    const rename: GraphOp[] = [{ kind: 'update-element', id: 's1', patch: { name: 'Calc 2' } }];
    const renamed = c7({ elements: [{ ...script, name: 'Calc 2' }, task('a'), task('b')], flows: before.flows });
    expect(reviews(texts(before, renamed, rename))).toHaveLength(0);
  });

  it('stays quiet without an engine target', () => {
    const lines = texts(graph(), graph({ elements: [script] }), [{ kind: 'create-element', element: script }]);
    expect(reviews(lines)).toHaveLength(0);
  });

  it('flags a loop condition, a called process and a timer value in one line', () => {
    const looped: RichGraphElement = { id: 'l', type: 'bpmn:Task', name: 'Loop', loop: { type: 'standard', condition: '${again}' } };
    const call: RichGraphElement = { id: 'c', type: 'bpmn:CallActivity', name: 'Call', calledElement: 'other' };
    const wait: RichGraphElement = { id: 'w', type: 'bpmn:IntermediateCatchEvent', name: 'Wait', eventDefinition: 'timer', timer: { type: 'duration', value: 'PT1H' } };
    const ops: GraphOp[] = [looped, call, wait].map((element) => ({ kind: 'create-element', element }));
    const lines = texts(c7(), c7({ elements: [looped, call, wait] }), ops);
    expect(reviews(lines)).toEqual([REVIEW([looped, call, wait].map(label).join(', '))]);
  });

  it('names three and counts the rest', () => {
    const many = ['a', 'b', 'c', 'd', 'e'].map((id): RichGraphElement => ({ id, type: 'bpmn:ScriptTask', name: id, script: `x${id}` }));
    const ops: GraphOp[] = many.map((element) => ({ kind: 'create-element', element }));
    expect(texts(c7(), c7({ elements: many }), ops)[0]).toBe(REVIEW(`${many.slice(0, 3).map(label).join(', ')} +2`));
  });

  it('is not hidden by the 8-line cap', () => {
    const many = Array.from({ length: 12 }, (_, i): RichGraphElement => ({ id: `t${i}`, type: 'bpmn:Task', name: `T${i}`, ...(i === 11 ? { calledElement: 'x' } : {}) }));
    const ops: GraphOp[] = many.map((element) => ({ kind: 'create-element', element }));
    expect(describeOps(c7(), c7({ elements: many }), ops)[0]).toContain(REVIEW('').slice(0, 20));
  });

  it('does not count the placeholders the app fills in as code the AI wrote', () => {
    const bare: RichGraphElement = { id: 'p', type: 'bpmn:ScriptTask', name: 'Bare', script: PLACEHOLDER.c7.script, scriptFormat: PLACEHOLDER.c7.scriptFormat };
    const wait: RichGraphElement = { id: 'w', type: 'bpmn:IntermediateCatchEvent', name: 'Wait', eventDefinition: 'timer', timer: { type: 'duration', value: PLACEHOLDER.timerOf.duration } };
    const withGateway = c7({
      elements: [bare, wait, task('a'), task('b')],
      flows: [{ id: 'f1', from: 'a', to: 'b', kind: 'sequence', condition: PLACEHOLDER.c7.condition }],
    });
    const ops: GraphOp[] = [
      { kind: 'create-element', element: bare },
      { kind: 'create-element', element: wait },
      { kind: 'create-flow', flow: withGateway.flows[0] },
    ];
    expect(reviews(texts(c7(), withGateway, ops))).toHaveLength(0);
    expect(newDiagramReview(withGateway)).toBeNull();
  });

  it('newDiagramReview flags code in a new Camunda diagram, and only there', () => {
    const flowed = c7({ elements: [script, task('a'), task('b')], flows: [{ id: 'f1', from: 'a', to: 'b', kind: 'sequence', condition: '${ok}' }] });
    expect(newDiagramReview(flowed)).toBe(REVIEW(`${label(script)}, ${t('ops.connection', { from: '"a"', to: '"b"' })}`));
    expect(newDiagramReview({ ...flowed, target: 'none' })).toBeNull();
    expect(newDiagramReview(c7({ elements: [task('a')] }))).toBeNull();
  });

  it('is translated', () => {
    useAppStore.setState({ locale: 'id' });
    const lines = texts(c7(), c7({ elements: [script] }), [{ kind: 'create-element', element: script }]);
    expect(lines.some((line) => line.startsWith('Tinjau sebelum deploy'))).toBe(true);
  });
});

describe('changedSummary', () => {
  const pooled = (poolName: string, elements: RichGraphElement[] = []) =>
    graph({
      process: { id: 'process_1', name: 'Process', kind: 'collaboration' },
      pools: [{ id: 'pool_a', name: poolName }],
      lanes: [
        { id: 'lane_a', name: 'Sales', order: 0, poolId: 'pool_a' },
        { id: 'lane_b', name: 'Legal', order: 1, poolId: 'pool_a' },
      ],
      elements,
    });

  it('names a pool rename next to other changes', () => {
    const notify = task('notify');
    expect(changedSummary(pooled('Shop'), pooled('Store', [notify]), [createOp('notify')], true)).toBe(
      'Changed: Renamed pool "Shop" to "Store", Added step "notify"',
    );
  });

  it('names a process rename', () => {
    const next = graph({ process: { id: 'process_1', name: 'Orders', kind: 'process' } });
    expect(changedSummary(graph(), next, [], true)).toBe('Changed: Renamed process "Process" to "Orders"');
  });

  it('shows both names for a name-only element update', () => {
    const prev = graph({ elements: [{ id: 'start', type: 'bpmn:StartEvent', name: 'Start' }] });
    const next = graph({ elements: [{ id: 'start', type: 'bpmn:StartEvent', name: 'Begin' }] });
    const ops: GraphOp[] = [{ kind: 'update-element', id: 'start', patch: { name: 'Begin' } }];
    expect(changedSummary(prev, next, ops, false)).toBe('Changed: Renamed start "Start" to "Begin"');
  });

  it('describes a lane reorder in a capitalised item, in both languages', () => {
    const prev = pooled('Shop');
    const next = { ...prev, lanes: prev.lanes!.map((lane) => ({ ...lane, order: 1 - lane.order })) };
    expect(changedSummary(prev, next, [], true)).toBe('Changed: Pool or lane layout');
    useAppStore.setState({ locale: 'id' });
    expect(changedSummary(prev, next, [], true)).toBe('Yang berubah: Susunan pool atau lane');
  });
});

describe('engine data', () => {
  const secret = 'ENGINE-ONLY-MARKER';
  const engineTask = (ext?: RichGraphElement['ext']): RichGraphElement => ({ ...task('pay'), ext });

  it('says that engine settings changed, never what they hold', () => {
    const prev = graph({ elements: [engineTask({ attrs: { 'camunda:topic': 'old' } })] });
    const next = graph({ elements: [engineTask({ attrs: { 'camunda:topic': secret } })] });
    const ops: GraphOp[] = [{ kind: 'update-element', id: 'pay', patch: { ext: next.elements[0].ext } }];
    const lines = describeOps(prev, next, ops);
    expect(lines).toEqual([t('ops.engineChanged', { what: `${t('kind.step')} "pay"` })]);
    expect(JSON.stringify(lines)).not.toContain(secret);
    expect(JSON.stringify(changedSummary(prev, next, ops, false))).not.toContain(secret);
  });

  it('keeps the plain wording when more than the engine data changed', () => {
    const prev = graph({ elements: [engineTask()] });
    const next = graph({ elements: [{ ...engineTask({ attrs: { 'camunda:topic': 'x' } }), name: 'Pay now' }] });
    const ops: GraphOp[] = [{ kind: 'update-element', id: 'pay', patch: { name: 'Pay now', ext: next.elements[0].ext } }];
    expect(describeOps(prev, next, ops)).toEqual([t('ops.updatedItem', { what: `${t('kind.step')} "Pay now"` })]);
  });

  it('names a flow whose engine data changed, and the containers', () => {
    const flow = (ext?: object) => ({ id: 'f', from: 'a', to: 'b', kind: 'sequence' as const, ext });
    const prev = graph({ elements: [task('a'), task('b')], flows: [flow()] });
    const next = graph({ elements: [task('a'), task('b')], flows: [flow({ attrs: { 'camunda:x': '1' } })] });
    const lines = describeOps(prev, next, [{ kind: 'update-flow', id: 'f', patch: { ext: next.flows[0].ext } }]);
    expect(lines).toEqual([t('ops.engineChanged', { what: t('ops.connection', { from: '"a"', to: '"b"' }) })]);

    const process = graph({ process: { id: 'p', name: 'Process', kind: 'process', ext: { attrs: { 'camunda:historyTimeToLive': '9' } } } });
    expect(describeOps(graph(), process, [])).toEqual([t('ops.engineContainers')]);
  });

  it('is worded in Indonesian too', () => {
    useAppStore.setState({ locale: 'id' });
    expect(t('ops.engineChanged', { what: 'x' })).toContain('pengaturan mesin');
  });
});
