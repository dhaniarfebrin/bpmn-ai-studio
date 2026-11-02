import { describe, expect, it } from 'vitest';
import type { LinkIssue } from '../../dmn/decisionLink';
import type { DmnIssue } from '../../dmn/dmnValidate';
import type { EngineIssue } from '../../engineLint/engineLint';
import type { FormIssue } from '../../forms/formValidate';
import type { RichGraph, RichGraphElement, RichGraphFlow } from '../../richGraphSchema';
import { fillPlaceholders } from '../../enginePlaceholders';
import { assignIds, emptyRegistry } from '../ids';
import { deriveNfr, deriveQuestions, type SourcedItem } from './questions';
import { NFR_CHARACTERISTICS, QUESTION_TEXT } from './questions.text';

const el = (id: string, type: string, name: string, extra: Partial<RichGraphElement> = {}) =>
  ({ id, type, name, ...extra }) as RichGraphElement;
const flow = (id: string, from: string, to: string, extra: Partial<RichGraphFlow> = {}) =>
  ({ id, from, to, kind: 'sequence', ...extra }) as RichGraphFlow;

function graph(
  elements: RichGraphElement[],
  flows: RichGraphFlow[] = [],
  extra: Partial<RichGraph> = {},
): RichGraph {
  return {
    version: 1,
    description: '',
    meta: { createdAt: '', updatedAt: '', originalPrompt: '', editHistory: [] },
    process: { id: 'P', name: 'Leave', kind: 'process' },
    elements,
    flows,
    ...extra,
  } as RichGraph;
}

const texts = (items: SourcedItem[]) => items.map((i) => i.item.text);
const keys = (items: SourcedItem[]) => items.map((i) => i.sourceKey);

// A clean process: start, one user task with a timer boundary-free timing attribute, end.
const clean = graph(
  [
    el('S', 'bpmn:StartEvent', 'Start'),
    el('T', 'bpmn:UserTask', 'Review request', { attributes: { duration: 'PT1H' } }),
    el('E', 'bpmn:EndEvent', 'End'),
  ],
  [flow('f1', 'S', 'T'), flow('f2', 'T', 'E')],
);

describe('deriveQuestions', () => {
  it('asks nothing about a clean process', () => {
    expect(deriveQuestions({ graph: clean, lang: 'en' })).toEqual([]);
  });

  it('marks every question as a derived item to confirm, with no requirement id', () => {
    const g = graph([el('S', 'bpmn:ServiceTask', 'Deduct')]);
    const items = deriveQuestions({ graph: g, lang: 'en' });
    expect(items.length).toBeGreaterThan(0);
    for (const { item } of items) {
      expect(item.status).toBe('confirm');
      expect(item.origin).toBe('derived');
      expect(item.reqId).toBeUndefined();
    }
  });

  it('asks for the system of a Service Task and the channel of a Send Task, not when set', () => {
    const g = graph([
      el('A', 'bpmn:ServiceTask', 'Deduct balance'),
      el('B', 'bpmn:SendTask', 'Notify employee'),
      el('C', 'bpmn:ServiceTask', 'Book room', { attributes: { system: 'Rooms' } }),
    ]);
    const items = deriveQuestions({ graph: g, lang: 'en' });
    expect(keys(items)).toContain('noSystem:A');
    expect(keys(items)).toContain('noChannel:B');
    expect(keys(items)).not.toContain('noSystem:C');
    expect(texts(items)).toContain('Which system does "Deduct balance" use, and through which interface?');
  });

  it('asks once about all automatic steps without an error path, skipping attached ones', () => {
    const g = graph([
      el('A', 'bpmn:ServiceTask', 'One', { attributes: { system: 'x' } }),
      el('B', 'bpmn:ServiceTask', 'Two', { attributes: { system: 'x' } }),
      el('C', 'bpmn:ServiceTask', 'Three', { attributes: { system: 'x' } }),
      el('X', 'bpmn:BoundaryEvent', 'Fails', { attachedTo: 'C', eventDefinition: 'error' }),
    ]);
    const q = deriveQuestions({ graph: g, lang: 'en' }).find((i) => i.sourceKey === 'noErrorPath');
    expect(q?.item.text).toContain('"One", "Two"');
    expect(q?.item.text).not.toContain('Three');
    expect(q?.item.refs).toEqual(['A', 'B']);
  });

  it('asks about missing timers only when there is a task and no timing anywhere', () => {
    const task = el('T', 'bpmn:UserTask', 'Do');
    expect(keys(deriveQuestions({ graph: graph([task]), lang: 'en' }))).toContain('noTimer');
    expect(keys(deriveQuestions({ graph: graph([el('S', 'bpmn:StartEvent', 'Start')]), lang: 'en' }))).not.toContain('noTimer');
    for (const timing of [
      el('X', 'bpmn:IntermediateCatchEvent', 'Wait', { eventDefinition: 'timer', timer: { type: 'duration', value: 'P1D' } }),
      el('Y', 'bpmn:UserTask', 'Slow', { attributes: { duration: '2 days' } }),
    ])
      expect(keys(deriveQuestions({ graph: graph([task, timing]), lang: 'en' }))).not.toContain('noTimer');
  });

  it('asks about a black-box pool', () => {
    const g = graph([], [], { pools: [{ id: 'Pool_1', name: 'HRIS', blackBox: true }] });
    const items = deriveQuestions({ graph: g, lang: 'en' });
    expect(keys(items)).toEqual(['blackBox:Pool_1']);
    expect(items[0].item.text).toContain('"HRIS"');
  });

  it('flags a threshold gateway without a condition, not a Yes/No review or a set condition', () => {
    const gw = (name: string) => [
      el('G', 'bpmn:ExclusiveGateway', name, { attributes: { duration: 'x' } }),
      el('A', 'bpmn:UserTask', 'HR approval'),
      el('B', 'bpmn:UserTask', 'Deduct'),
    ];
    const open = [flow('f1', 'G', 'A', { label: 'Yes' }), flow('f2', 'G', 'B', { label: 'No', default: true })];
    const ask = (g: RichGraph) =>
      deriveQuestions({ graph: g, lang: 'en' }).find((i) => i.sourceKey === 'gatewayCondition');
    expect(ask(graph(gw('More than 5 days?'), open))?.item.text).toBe(
      'No condition is defined for these decisions: "More than 5 days?". What rule decides each one?',
    );
    expect(ask(graph(gw('Approved by manager?'), open))).toBeUndefined();
    for (const name of ['Lebih dari 5 hari?', 'Amount under limit?', 'Within a week?'])
      expect(ask(graph(gw(name), open)), name).toBeDefined();
    const set = [flow('f1', 'G', 'A', { condition: 'days > 5' }), flow('f2', 'G', 'B', { default: true })];
    expect(ask(graph(gw('More than 5 days?'), set))).toBeUndefined();
    expect(ask(graph(gw('More than 5 days?'), [flow('f1', 'G', 'A')]))).toBeDefined();
  });

  it('flags a split of 3 or more branches with no conditions, and lists several gateways in one question', () => {
    const g = graph(
      [
        el('G1', 'bpmn:ExclusiveGateway', 'Which kind?', { attributes: { duration: 'x' } }),
        el('G2', 'bpmn:ExclusiveGateway', 'Amount over limit?'),
        el('G3', 'bpmn:ExclusiveGateway', 'Approved by manager?'),
        el('A', 'bpmn:UserTask', 'A'),
        el('B', 'bpmn:UserTask', 'B'),
        el('C', 'bpmn:UserTask', 'C'),
      ],
      [
        flow('a1', 'G1', 'A'), flow('a2', 'G1', 'B'), flow('a3', 'G1', 'C'),
        flow('b1', 'G2', 'A', { label: 'Yes' }), flow('b2', 'G2', 'B', { default: true }),
        flow('c1', 'G3', 'A', { label: 'Yes' }), flow('c2', 'G3', 'B', { default: true }),
      ],
    );
    const items = deriveQuestions({ graph: g, lang: 'en' }).filter((i) => i.sourceKey === 'gatewayCondition');
    expect(items).toHaveLength(1);
    expect(items[0].item.text).toContain('"Which kind?", "Amount over limit?"');
    expect(items[0].item.text).not.toContain('Approved by manager?');
    expect(items[0].item.refs).toEqual(['G1', 'G2']);
  });

  it('leave request sample: only "More than 5 days?" is flagged', () => {
    const g = graph(
      [
        el('S', 'bpmn:StartEvent', 'Start'),
        el('Fill', 'bpmn:UserTask', 'Fill in leave form', { attributes: { duration: 'x' } }),
        el('G1', 'bpmn:ExclusiveGateway', 'Approved by manager?'),
        el('G2', 'bpmn:ExclusiveGateway', 'More than 5 days?'),
        el('G3', 'bpmn:ExclusiveGateway', 'Approved by HR?'),
        el('E', 'bpmn:EndEvent', 'End'),
      ],
      [
        flow('1', 'S', 'Fill'), flow('2', 'Fill', 'G1'),
        flow('3', 'G1', 'G2', { label: 'Yes' }), flow('4', 'G1', 'E', { label: 'No', default: true }),
        flow('5', 'G2', 'G3', { label: 'Yes' }), flow('6', 'G2', 'E', { label: 'No', default: true }),
        flow('7', 'G3', 'E', { label: 'Yes' }), flow('8', 'G3', 'E', { label: 'No', default: true }),
      ],
    );
    const q = deriveQuestions({ graph: g, lang: 'en' }).filter((i) => i.sourceKey === 'gatewayCondition');
    expect(q).toHaveLength(1);
    expect(q[0].item.refs).toEqual(['G2']);
  });

  it('asks about User Tasks without a form only when the form ids are given', () => {
    const g = graph([el('A', 'bpmn:UserTask', 'Fill'), el('B', 'bpmn:UserTask', 'Review')]);
    const noForm = (formTaskIds?: string[]) =>
      deriveQuestions({ graph: g, lang: 'en', formTaskIds }).filter((i) => i.sourceKey === 'noForm');
    expect(noForm()).toEqual([]);
    const items = noForm(['A']);
    expect(items).toHaveLength(1);
    expect(items[0].item.text).toContain('"Review"');
    expect(items[0].item.text).not.toContain('"Fill"');
    expect(items[0].item.refs).toEqual(['B']);
    expect(noForm(['A', 'B'])).toEqual([]);
  });

  it('turns semantic issues into questions with names instead of ids', () => {
    const g = graph([el('Task_9', 'bpmn:UserTask', 'Approve', { attributes: { duration: 'x' } })], [flow('f1', 'Task_9', 'Missing_1')]);
    const items = deriveQuestions({ graph: g, lang: 'en' });
    const semantic = items.filter((i) => i.sourceKey.startsWith('semantic:'));
    expect(semantic.length).toBeGreaterThan(0);
    for (const s of semantic) expect(s.item.text).not.toContain('Task_9');
    expect(semantic.some((s) => s.item.refs.length > 0)).toBe(true);
  });

  it('turns a step that still holds a placeholder into a question', () => {
    const raw = graph(
      [el('S', 'bpmn:StartEvent', 'Start'), el('T', 'bpmn:SendTask', 'Notify', { attributes: { system: 'Mail', duration: 'x' } }), el('E', 'bpmn:EndEvent', 'End')],
      [flow('f1', 'S', 'T'), flow('f2', 'T', 'E')],
      { target: 'c7' },
    );
    const { graph: filled } = fillPlaceholders(raw);
    const items = deriveQuestions({ graph: filled, lang: 'en' });
    expect(items.find((i) => i.sourceKey === 'placeholder:T')?.item.text).toBe(
      'The engine settings of "Notify" still hold a placeholder (implementation). What is the real value?',
    );
    expect(keys(deriveQuestions({ graph: raw, lang: 'en' }))).not.toContain('placeholder:T');
  });

  it('turns link, form, DMN and engine results into questions', () => {
    const g = graph([
      el('B', 'bpmn:BusinessRuleTask', 'Check days', { attributes: { duration: 'x' } }),
      el('F', 'bpmn:UserTask', 'Fill'),
    ]);
    const linkIssues: LinkIssue[] = [
      { code: 'unlinked', elementId: 'B', name: 'Check days' },
      { code: 'dangling', elementId: 'B', name: 'Check days', decisionId: 'Dec_9' },
    ];
    const formIssues: FormIssue[] = [
      { severity: 'warning', code: 'labelEmpty', taskId: 'F', fieldKey: 'days', message: 'field days has no label' },
    ];
    const dmnIssues: DmnIssue[] = [
      { severity: 'warning', code: 'emptyRule', ids: ['Rule_1'], text: 'rule has no output' },
    ];
    const engineIssues: EngineIssue[] = [
      { elementId: 'B', entryIds: [], code: 'c7.implementationRequired', severity: 'error', rule: 'c7/x', message: 'needs an implementation', params: { element: 'Check days' } },
      { elementId: 'B', entryIds: [], code: 'x.info', severity: 'info', rule: 'c7/y', message: 'skip me', params: {} },
    ];
    const items = deriveQuestions({ graph: g, lang: 'en', linkIssues, formIssues, dmnIssues, engineIssues });
    expect(texts(items)).toEqual(
      expect.arrayContaining([
        'Business rule task "Check days" has no decision linked. Which decision does it run?',
        'Business rule task "Check days" points to the decision "Dec_9", which does not exist. Which decision does it run?',
        'Form of "Fill": field days has no label',
        'Decision table: rule has no output',
        'Engine check on "Check days": needs an implementation',
      ]),
    );
    expect(texts(items).join('\n')).not.toContain('skip me');
    expect(items.find((i) => i.sourceKey.startsWith('form:'))?.item.refs).toEqual(['F', 'days']);
  });

  it('gives every item a unique source key, even for repeated issues', () => {
    const dmnIssues: DmnIssue[] = [
      { severity: 'warning', code: 'c', ids: ['R'], text: 'one' },
      { severity: 'warning', code: 'c', ids: ['R'], text: 'two' },
    ];
    const items = deriveQuestions({ graph: clean, lang: 'en', dmnIssues });
    expect(keys(items)).toEqual(['dmn:c:R', 'dmn:c:R#2']);
  });

  it('keeps ids stable: a new question does not renumber the earlier ones', () => {
    const one = graph([el('A', 'bpmn:ServiceTask', 'A', { attributes: { duration: 'x' } })]);
    const two = graph([
      el('A', 'bpmn:ServiceTask', 'A', { attributes: { duration: 'x' } }),
      el('B', 'bpmn:SendTask', 'B'),
    ]);
    const first = assignIds(emptyRegistry(), 'Q', keys(deriveQuestions({ graph: one, lang: 'en' })));
    const second = assignIds(first.registry, 'Q', keys(deriveQuestions({ graph: two, lang: 'en' })));
    expect(second.ids.get('noSystem:A')).toBe(first.ids.get('noSystem:A'));
  });

  it('writes the question wording in the document language', () => {
    const g = graph([el('A', 'bpmn:ServiceTask', 'Potong saldo', { attributes: { duration: 'x' } })]);
    const items = deriveQuestions({ graph: g, lang: 'id' });
    expect(texts(items)).toContain('Sistem apa yang dipakai "Potong saldo", dan lewat antarmuka apa?');
  });
});

describe('deriveNfr', () => {
  it('lists the ISO 25010 characteristics, every item to confirm', () => {
    const items = deriveNfr('en');
    expect(keys(items)).toEqual(NFR_CHARACTERISTICS.map((c) => `nfr:${c}`));
    for (const { item } of items) {
      expect(item.status).toBe('confirm');
      expect(item.origin).toBe('derived');
      expect(item.text).toContain('to confirm');
    }
  });

  it('never proposes a number', () => {
    for (const lang of ['en', 'id'] as const)
      for (const { item } of deriveNfr(lang)) expect(item.text).not.toMatch(/\d/);
  });

  it('does not depend on the diagram', () => {
    expect(deriveNfr('en')).toEqual(deriveNfr('en'));
  });
});

describe('question text tables', () => {
  const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  it('have the same keys and {placeholders} in both languages, none empty', () => {
    const { en, id } = QUESTION_TEXT;
    expect(Object.keys(id).sort()).toEqual(Object.keys(en).sort());
    for (const k of Object.keys(en) as (keyof typeof en)[]) {
      expect(id[k].trim(), k).not.toBe('');
      expect(placeholders(id[k]), k).toEqual(placeholders(en[k]));
    }
  });
});
