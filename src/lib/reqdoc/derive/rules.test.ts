import { describe, expect, it } from 'vitest';
import { linkDecision } from '../../dmn/decisionLink';
import type { DmnProjection } from '../../dmn/dmnProject';
import type { RichGraph, RichGraphElement, RichGraphFlow } from '../../richGraphSchema';
import { emptyRegistry } from '../ids';
import { RULES_TEXT } from './rules.text';
import { deriveRules } from './rules';

const stamp = '2026-01-01T00:00:00.000Z';
const el = (id: string, type: RichGraphElement['type'], name: string, more: Partial<RichGraphElement> = {}): RichGraphElement => ({
  id,
  type,
  name,
  ...more,
});
const flow = (id: string, from: string, to: string, more: Partial<RichGraphFlow> = {}): RichGraphFlow => ({
  id,
  from,
  to,
  kind: 'sequence',
  ...more,
});
const graph = (elements: RichGraphElement[], flows: RichGraphFlow[], target?: 'c7' | 'c8'): RichGraph => ({
  version: 1,
  description: 'd',
  meta: { createdAt: stamp, updatedAt: stamp, originalPrompt: 'p', editHistory: [] },
  process: { id: 'P', name: 'P', kind: 'process' },
  ...(target ? { target } : {}),
  elements,
  flows,
});
const run = (g: RichGraph, dmn: DmnProjection | null = null, extra: { dmnUnreadable?: boolean } = {}, registry = emptyRegistry()) =>
  deriveRules({ graph: g, dmn, registry, lang: 'en', ...extra });

// Start -> Review -> "Approved by manager?" (Yes / No default) -> "More than 5 days?" -> ...
const leave = () =>
  graph(
    [
      el('s', 'bpmn:StartEvent', 'Start'),
      el('g1', 'bpmn:ExclusiveGateway', 'Approved by manager?'),
      el('hr', 'bpmn:UserTask', 'HR approval'),
      el('rej', 'bpmn:SendTask', 'Notify rejected'),
      el('g2', 'bpmn:ExclusiveGateway', 'More than 5 days?'),
      el('end', 'bpmn:EndEvent', 'Done'),
    ],
    [
      flow('f1', 's', 'g1'),
      flow('f2', 'g1', 'g2', { label: 'Yes' }),
      flow('f3', 'g1', 'rej', { label: 'No', default: true }),
      flow('f4', 'g2', 'hr', { label: 'Yes', condition: 'days > 5' }),
      flow('f5', 'g2', 'end', { label: 'No', default: true }),
      flow('f6', 'hr', 'end'),
      flow('f7', 'rej', 'end'),
    ],
  );

const projection = (decisions: DmnProjection['decisions'], inputData: DmnProjection['inputData'] = []): DmnProjection => ({
  target: 'none',
  decisions,
  inputData,
  other: [],
});

const leaveDecision: DmnProjection['decisions'][number] = {
  id: 'leaveApproval',
  name: 'Leave approval',
  logic: 'table',
  requires: { decisions: [], inputs: ['days'] },
  table: {
    hitPolicy: 'UNIQUE',
    inputs: [
      { id: 'i1', label: 'Leave type', expr: 'type' },
      { id: 'i2', expr: 'days' },
    ],
    outputs: [{ id: 'o1', label: 'Approver', name: 'approver' }],
    rules: [
      { id: 'r1', when: ['"annual"', '> 5'], then: ['"HR"'] },
      { id: 'r2', when: ['-', '<= 5'], then: ['"Manager"'], note: 'short leave' },
      { id: 'r3', when: ['', ''], then: [''] },
    ],
  },
};

describe('gateways', () => {
  it('lists a decision point per gateway with branches, default and a business rule id', () => {
    const { items } = run(leave());
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      reqId: 'BR-01',
      origin: 'derived',
      status: 'confirm',
      refs: ['g1', 'f2', 'f3'],
    });
    expect(items[0].text).toBe(
      'Decision "Approved by manager?": exactly one of these paths is taken. Yes leads to "More than 5 days?"; No (default) leads to "Notify rejected". The condition is not defined for: Yes.',
    );
    expect(items[1]).toMatchObject({ reqId: 'BR-02', status: 'ok' });
    expect(items[1].text).toContain('Yes (days > 5) leads to "HR approval"; No (default) leads to "Done".');
  });

  it('skips parallel gateways and joins with one outgoing flow', () => {
    const g = graph(
      [el('s', 'bpmn:StartEvent', 'S'), el('p', 'bpmn:ParallelGateway', 'Fork'), el('j', 'bpmn:ExclusiveGateway', 'Join'), el('a', 'bpmn:Task', 'A'), el('b', 'bpmn:Task', 'B')],
      [flow('1', 's', 'p'), flow('2', 'p', 'a'), flow('3', 'p', 'b'), flow('4', 'a', 'j'), flow('5', 'b', 'j'), flow('6', 'j', 's')],
    );
    expect(run(g).items).toEqual([expect.objectContaining({ text: RULES_TEXT.en.none, status: 'ok', refs: [] })]);
  });

  it('treats a placeholder condition as no condition and shows a plain branch', () => {
    const g = graph(
      [el('g', 'bpmn:ExclusiveGateway', 'Check'), el('a', 'bpmn:Task', 'A'), el('b', 'bpmn:Task', 'B')],
      [flow('1', 'g', 'a', { condition: '${false}' }), flow('2', 'g', 'b', { default: true })],
      'c7',
    );
    const [item] = run(g).items;
    expect(item.status).toBe('confirm');
    expect(item.text).toContain('a path with no label or condition leads to "A"; otherwise leads to "B".');
    expect(item.text).toContain('The condition is not defined for: A.');
    expect(item.text).not.toContain('${false}');
  });

  it('does not ask for conditions on an event-based gateway', () => {
    const g = graph(
      [el('g', 'bpmn:EventBasedGateway', 'Wait'), el('a', 'bpmn:IntermediateCatchEvent', 'Reply'), el('b', 'bpmn:IntermediateCatchEvent', '')],
      [flow('1', 'g', 'a'), flow('2', 'g', 'b')],
    );
    const [item] = run(g).items;
    expect(item.status).toBe('ok');
    expect(item.text).toContain('Wait point "Wait"');
    expect(item.text).toContain('"unnamed step"');
  });

  it('numbers in flow order, not element order', () => {
    const g = leave();
    g.elements.reverse();
    const { items } = run(g);
    expect(items.map((i) => [i.reqId, i.refs[0]])).toEqual([
      ['BR-01', 'g1'],
      ['BR-02', 'g2'],
    ]);
  });
});

describe('loops', () => {
  const task = (loop: RichGraphElement['loop']) => run(graph([el('t', 'bpmn:Task', 'Check docs', { loop })], [])).items[0];

  it('standard loop with a condition, tested before or after', () => {
    expect(task({ type: 'standard', condition: 'incomplete', testBefore: true, maximum: 3 }).text).toBe(
      'Step "Check docs" repeats while incomplete. It repeats at most 3 times.',
    );
    expect(task({ type: 'standard', condition: 'incomplete' }).text).toBe('Step "Check docs" runs, then repeats while incomplete.');
  });

  it('standard loop without a condition is to confirm', () => {
    expect(task({ type: 'standard' })).toMatchObject({ status: 'confirm', reqId: 'BR-01' });
    expect(task({ type: 'standard', condition: '=false' }).status).toBe('confirm');
  });

  it('multi-instance: sequential and parallel, cardinality and completion', () => {
    expect(task({ type: 'sequential', cardinality: '3', completionCondition: 'done' })).toMatchObject({
      status: 'ok',
      text: 'Step "Check docs" runs once per item, one after another. Number of items: 3. It stops early when done.',
    });
    expect(task({ type: 'parallel' })).toMatchObject({ status: 'confirm' });
    expect(task({ type: 'parallel' }).text).toContain('all at the same time');
  });
});

describe('decision tables', () => {
  it('writes a header, one business rule per row and a table view', () => {
    const g = graph([el('brt', 'bpmn:BusinessRuleTask', 'Decide approver')], []);
    const linked = linkDecision(g, 'brt', { decisionId: 'leaveApproval' });
    if (!linked.ok) throw new Error('link failed');
    const { items, tables } = run(linked.graph, projection([leaveDecision], [{ id: 'days', name: 'Days of leave' }]));
    expect(items[0]).toMatchObject({ status: 'ok', refs: ['leaveApproval', 'brt'] });
    expect(items[0].reqId).toBeUndefined();
    expect(items[0].text).toBe(
      'Decision table "Leave approval": exactly one rule can match. Inputs: Leave type, days. Outputs: Approver. It also needs: Days of leave. Used by: Decide approver.',
    );
    expect(items.slice(1, 4).map((i) => [i.reqId, i.status])).toEqual([
      ['BR-01', 'ok'],
      ['BR-02', 'ok'],
      ['BR-03', 'confirm'],
    ]);
    expect(items[1].text).toBe('When Leave type: "annual"; days: > 5, then Approver: "HR".');
    expect(items[2].text).toBe('When days: <= 5, then Approver: "Manager". Note: short leave.');
    expect(items[3].text).toBe('In every case: the rule sets no result.');
    expect(items[4]).toMatchObject({ text: 'Step "Decide approver" evaluates decision "Leave approval".', status: 'ok', refs: ['brt', 'leaveApproval'] });
    expect(tables).toEqual([
      {
        decisionId: 'leaveApproval',
        name: 'Leave approval',
        hitPolicy: 'UNIQUE',
        inputs: ['Leave type', 'days'],
        outputs: ['Approver'],
        rows: [
          { reqId: 'BR-01', when: ['Leave type: "annual"', 'days: > 5'], then: ['Approver: "HR"'] },
          { reqId: 'BR-02', when: ['days: <= 5'], then: ['Approver: "Manager"'], note: 'short leave' },
          { reqId: 'BR-03', when: [], then: [] },
        ],
        usedBy: ['Decide approver'],
      },
    ]);
  });

  it('names the hit policy and aggregation, and flags a table with no rules', () => {
    const d = {
      id: 'fee',
      logic: 'table' as const,
      requires: { decisions: ['base'], inputs: [] },
      table: {
        hitPolicy: 'COLLECT',
        aggregation: 'SUM',
        inputs: [],
        outputs: [{ id: 'o', name: 'fee' }],
        rules: [],
      },
    };
    const base = { id: 'base', name: 'Base fee', logic: 'other' as const, requires: { decisions: [], inputs: [] } };
    const { items } = run(graph([], []), projection([d, base]));
    expect(items[0]).toMatchObject({ status: 'confirm', text: expect.stringContaining('all matching rules apply and their results are collected.') });
    expect(items[0].text).toContain('Results are combined by: sum.');
    expect(items[0].text).toContain('It also needs: Base fee.');
    expect(items[0].text).toContain('No step calls this decision. The table has no rules yet.');
    expect(items[1]).toMatchObject({ status: 'confirm', text: 'Decision "Base fee" uses logic that this document does not describe.' });
  });

  it('keeps an unknown hit policy as written and reads a literal decision as a business rule', () => {
    const t = projection([
      {
        id: 'lit',
        name: 'Tax',
        logic: 'literal',
        requires: { decisions: [], inputs: [] },
        literal: { text: 'amount * rate', variable: 'tax' },
      },
      {
        id: 'odd',
        logic: 'table',
        requires: { decisions: [], inputs: [] },
        table: { hitPolicy: 'SOMETHING', inputs: [], outputs: [], rules: [] },
      },
    ]);
    const { items, tables } = run(graph([], []), t);
    expect(items[0]).toMatchObject({ reqId: 'BR-01', status: 'ok' });
    expect(items[0].text).toBe('Decision "Tax" is calculated by the expression: amount * rate. The result is called "tax". No step calls this decision.');
    expect(items[1].text).toContain('Decision table "odd": SOMETHING.');
    expect(tables.map((x) => x.decisionId)).toEqual(['odd']);
  });

  it('says so when the decision file could not be read', () => {
    const { items } = run(graph([], []), null, { dmnUnreadable: true });
    expect(items[0]).toMatchObject({ text: RULES_TEXT.en['dmn.unreadable'], status: 'confirm', refs: [] });
    expect(items).toHaveLength(1);
  });
});

describe('decision links', () => {
  const base = () => graph([el('brt', 'bpmn:BusinessRuleTask', 'Decide approver')], []);

  it.each(['none', 'c7', 'c8'] as const)('reads the link on %s and the result variable', (target) => {
    const g = { ...base(), ...(target === 'none' ? {} : { target }) };
    const linked = linkDecision(g, 'brt', { decisionId: 'leaveApproval', resultVariable: 'approver' });
    if (!linked.ok) throw new Error('link failed');
    const [link] = run(linked.graph, projection([leaveDecision])).items.slice(-1);
    expect(link.status).toBe('ok');
    expect(link.text).toContain('evaluates decision "Leave approval"');
    if (target !== 'none') expect(link.text).toContain('The result is kept in "approver".');
  });

  it('a task with no link, a missing decision and a missing file are to confirm', () => {
    expect(run(base()).items[0]).toMatchObject({
      status: 'confirm',
      text: 'Step "Decide approver" is a business rule step with no decision linked.',
    });
    const linked = linkDecision(base(), 'brt', { decisionId: 'gone' });
    if (!linked.ok) throw new Error('link failed');
    expect(run(linked.graph, projection([])).items[0].text).toBe(
      'Step "Decide approver" points to decision "gone", which is not in the decision file.',
    );
    expect(run(linked.graph, null).items[0]).toMatchObject({
      status: 'confirm',
      text: 'Step "Decide approver" points to decision "gone", but no decision table is available.',
    });
  });
});

describe('ids and language', () => {
  it('keeps numbers when a gateway is added or removed, and never reuses one', () => {
    const first = run(leave());
    const g = leave();
    g.elements = g.elements.filter((e) => e.id !== 'g1');
    g.flows = g.flows.filter((f) => f.from !== 'g1' && f.to !== 'g1');
    const second = run(g, null, {}, first.registry);
    expect(second.items.map((i) => i.reqId)).toEqual(['BR-02']);
    const added = { ...g, elements: [...g.elements], flows: [...g.flows] };
    added.elements.push(el('g3', 'bpmn:ExclusiveGateway', 'New'), el('x', 'bpmn:Task', 'X'));
    added.flows.push(flow('f8', 'hr', 'g3'), flow('f9', 'g3', 'x', { default: true }), flow('f10', 'g3', 'end', { condition: 'ok' }));
    // g1 is retired: its BR-01 is not given to the new gateway.
    const third = run(added, null, {}, second.registry);
    expect(third.items.map((i) => [i.reqId, i.refs[0]])).toEqual([
      ['BR-02', 'g2'],
      ['BR-03', 'g3'],
    ]);
  });

  it('does not change the input registry', () => {
    const registry = emptyRegistry();
    run(leave(), null, {}, registry);
    expect(registry).toEqual(emptyRegistry());
  });

  it('writes Indonesian wording from the same facts', () => {
    const { items } = deriveRules({ graph: leave(), dmn: null, registry: emptyRegistry(), lang: 'id' });
    expect(items[0].text).toBe(
      'Keputusan "Approved by manager?": tepat satu dari jalur berikut yang diambil. Yes menuju "More than 5 days?"; No (bawaan) menuju "Notify rejected". Kondisi belum ditentukan untuk: Yes.',
    );
  });

  it('has the same keys and placeholders in both languages', () => {
    const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    expect(Object.keys(RULES_TEXT.id).sort()).toEqual(Object.keys(RULES_TEXT.en).sort());
    for (const k of Object.keys(RULES_TEXT.en) as (keyof typeof RULES_TEXT.en)[]) {
      expect(RULES_TEXT.id[k].trim(), k).not.toBe('');
      expect(names(RULES_TEXT.id[k]), k).toEqual(names(RULES_TEXT.en[k]));
    }
  });
});
