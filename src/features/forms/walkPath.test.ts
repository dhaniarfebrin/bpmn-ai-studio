import { describe, expect, it } from 'vitest';
import { getTemplate } from '@/features/chat/templates';
import type { FormValues } from '@/lib/forms/formConditions';
import { createFormSpec, type FormSpec } from '@/lib/forms/formSpec';
import { field } from '@/lib/forms/testUtils';
import type { RichGraph, RichGraphElement, RichGraphFlow } from '@/lib/richGraphSchema';
import { collectedRows, computeWalk, editsFrom, evalCondition, MAX_STEPS } from './walkPath';

const TODAY = new Date(2026, 2, 10);

/** The forms the mock model writes for the leave request: the applicant's data, then a decision that shows it. */
function leaveForms(): Record<string, FormSpec> {
  const options = [
    { value: 'annual', label: 'Annual' },
    { value: 'sick', label: 'Sick' },
    { value: 'other', label: 'Other' },
  ];
  const first = createFormSpec('t_form', {
    fields: [
      field('fullName', { label: 'Full name', required: true }),
      field('leaveType', { kind: 'select', label: 'Leave type', options }),
      field('startDate', { kind: 'date', label: 'Start date' }),
      field('endDate', { kind: 'date', label: 'End date' }),
      field('reason', {
        kind: 'textarea',
        label: 'Reason',
        showIf: { field: 'leaveType', op: 'eq', value: 'other' },
      }),
    ],
  });
  const decide = (taskId: string) =>
    createFormSpec(taskId, {
      fields: [
        field('fullName', { kind: 'display', label: 'Full name', sourceTaskId: 't_form' }),
        field('approved', { kind: 'boolean', label: 'Approve this request?' }),
        field('managerNote', {
          kind: 'textarea',
          label: 'Note',
          showIf: { field: 'approved', op: 'eq', value: false },
        }),
      ],
    });
  return { t_form: first, t_review: decide('t_review'), t_hr: decide('t_hr') };
}

const ids = (steps: { id: string }[]) => steps.map((s) => s.id);
const leave = () => getTemplate('leave-request', 'en');

describe('the leave request walk', () => {
  it('goes from the start through the forms to the approval, skipping HR for a short leave', () => {
    const short = leave().flows.find((f) => f.from === 'g_long' && f.to === 't_deduct')!;
    const { steps } = computeWalk({
      graph: leave(),
      forms: leaveForms(),
      choices: { g_long: short.id },
      today: TODAY,
    });
    expect(ids(steps)).toEqual([
      'start',
      't_form',
      't_review',
      'g_ok',
      'g_long',
      't_deduct',
      't_confirm',
      'end_ok',
    ]);
    expect(steps.map((s) => s.kind)).toEqual([
      'start',
      'form',
      'form',
      'decision',
      'decision',
      'auto',
      'auto',
      'end',
    ]);
  });

  it('takes the happy path through HR when nothing decides the long-leave gateway', () => {
    const { steps } = computeWalk({ graph: leave(), forms: leaveForms(), today: TODAY });
    expect(ids(steps)).toContain('t_hr');
  });

  it('goes through HR when the presenter picks the long leave', () => {
    const toHr = leave().flows.find((f) => f.from === 'g_long' && f.to === 't_hr')!;
    const { steps } = computeWalk({
      graph: leave(),
      forms: leaveForms(),
      choices: { g_long: toHr.id },
      today: TODAY,
    });
    expect(ids(steps)).toEqual([
      'start',
      't_form',
      't_review',
      'g_ok',
      'g_long',
      't_hr',
      'g_hr',
      't_deduct',
      't_confirm',
      'end_ok',
    ]);
  });

  it('remembers the flow that led to each step', () => {
    const { steps } = computeWalk({ graph: leave(), forms: leaveForms(), today: TODAY });
    expect(steps[0].viaFlowId).toBeUndefined();
    expect(steps.find((s) => s.id === 't_review')!.viaFlowId).toBe(
      leave().flows.find((f) => f.to === 't_review')!.id
    );
  });

  it('carries what the first form collected into the display field of the next', () => {
    const toHr = leave().flows.find((f) => f.from === 'g_long' && f.to === 't_hr')!;
    const { values } = computeWalk({
      graph: leave(),
      forms: leaveForms(),
      edits: { t_form: { fullName: 'Budi Santoso' } },
      choices: { g_long: toHr.id },
      today: TODAY,
    });
    expect(values.t_form.fullName).toBe('Budi Santoso');
    expect(values.t_review.fullName).toBe('Budi Santoso');
    expect(values.t_hr.fullName).toBe('Budi Santoso');
  });

  it('shows a choice made earlier by its label in a later display field', () => {
    const forms = leaveForms();
    forms.t_review.fields.push(
      field('leaveType', { kind: 'display', label: 'Leave type', sourceTaskId: 't_form' })
    );
    const { values } = computeWalk({ graph: leave(), forms, today: TODAY });
    expect(values.t_form.leaveType).toBe('annual');
    expect(values.t_review.leaveType).toBe('Annual');
  });

  it('fills the first form with sample data that fits its fields', () => {
    const { values, samples } = computeWalk({ graph: leave(), forms: leaveForms(), today: TODAY });
    expect(values.t_form).toMatchObject({
      fullName: 'Rina Wijaya',
      leaveType: 'annual',
      startDate: '2026-03-11',
      endDate: '2026-03-15',
    });
    expect(values.t_review.approved).toBe(true);
    expect(samples.t_form).toEqual(expect.objectContaining({ fullName: 'Rina Wijaya' }));
  });

  it('decides with the yes/no field of the form before it, then falls back to the happy-path branch', () => {
    const toHr = leave().flows.find((f) => f.from === 'g_long' && f.to === 't_hr')!;
    const { steps } = computeWalk({
      graph: leave(),
      forms: leaveForms(),
      choices: { g_long: toHr.id },
      today: TODAY,
    });
    const ok = steps.find((s) => s.id === 'g_ok')!.decision!;
    expect(ok.reason).toBe('field');
    expect(ok.field).toMatchObject({ taskId: 't_review', key: 'approved', value: true });
    // `approved` is spent on the first gateway; the next question has nothing to read.
    const long = computeWalk({ graph: leave(), forms: leaveForms(), today: TODAY }).steps.find(
      (s) => s.id === 'g_long'
    )!.decision!;
    expect(long.reason).toBe('default');
    expect(long.branches.find((b) => b.flowId === long.chosen)!.label).toBe('Yes');
    // The HR form has its own `approved`.
    expect(steps.find((s) => s.id === 'g_hr')!.decision).toMatchObject({
      reason: 'field',
      field: { taskId: 't_hr' },
    });
  });

  it('follows an entered "no" to the rejection', () => {
    const { steps } = computeWalk({
      graph: leave(),
      forms: leaveForms(),
      edits: { t_review: { approved: false } },
      today: TODAY,
    });
    expect(ids(steps)).toEqual([
      'start',
      't_form',
      't_review',
      'g_ok',
      't_reject_mgr',
      'end_rejected',
    ]);
    expect(steps.find((s) => s.id === 'g_ok')!.decision!.field!.value).toBe(false);
  });

  it('lets the presenter pick another branch', () => {
    const flows = leave().flows;
    const toDeduct = flows.find((f) => f.from === 'g_long' && f.to === 't_deduct')!;
    const { steps } = computeWalk({
      graph: leave(),
      forms: leaveForms(),
      choices: { g_long: toDeduct.id },
      today: TODAY,
    });
    expect(ids(steps)).toEqual([
      'start',
      't_form',
      't_review',
      'g_ok',
      'g_long',
      't_deduct',
      't_confirm',
      'end_ok',
    ]);
    expect(steps.find((s) => s.id === 'g_long')!.decision).toMatchObject({
      reason: 'manual',
      chosen: toDeduct.id,
    });
  });

  it('does not let a later gateway read the answer a manual pick overrode', () => {
    const flows = leave().flows;
    const toYes = flows.find((f) => f.from === 'g_ok' && f.to === 'g_long')!;
    const { steps } = computeWalk({
      graph: leave(),
      forms: leaveForms(),
      edits: { t_review: { approved: false } },
      choices: { g_ok: toYes.id },
      today: TODAY,
    });
    expect(ids(steps)).toContain('t_hr');
    expect(steps.find((s) => s.id === 'g_long')!.decision!.reason).toBe('default');
  });

  it('ignores a choice that is not a branch of the gateway', () => {
    const { steps } = computeWalk({
      graph: leave(),
      forms: leaveForms(),
      choices: { g_ok: 'no_such_flow' },
      today: TODAY,
    });
    expect(steps.find((s) => s.id === 'g_ok')!.decision!.reason).toBe('field');
  });

  it('shows a task without a form as a step with no values', () => {
    const { steps, values } = computeWalk({ graph: leave(), forms: {}, today: TODAY });
    expect(steps.filter((s) => s.kind === 'form').map((s) => s.id)).toEqual([
      't_form',
      't_review',
      't_hr',
    ]);
    expect(values).toEqual({});
  });
});

const el = (id: string, type: string, name = id): RichGraphElement =>
  ({ id, type, name }) as RichGraphElement;
const flow = (from: string, to: string, extra: Partial<RichGraphFlow> = {}): RichGraphFlow => ({
  id: `${from}_${to}`,
  from,
  to,
  kind: 'sequence',
  ...extra,
});
function graph(elements: RichGraphElement[], flows: RichGraphFlow[]): RichGraph {
  return {
    version: 1,
    description: '',
    meta: { createdAt: '', updatedAt: '', originalPrompt: '', editHistory: [] },
    process: { id: 'p', name: 'P', kind: 'process' },
    elements,
    flows,
  };
}

describe('gateway conditions and other shapes', () => {
  const decide = graph(
    [
      el('s', 'bpmn:StartEvent'),
      el('ask', 'bpmn:UserTask', 'Ask'),
      el('g', 'bpmn:ExclusiveGateway', 'Big order?'),
      el('big', 'bpmn:UserTask', 'Big'),
      el('small', 'bpmn:UserTask', 'Small'),
      el('e', 'bpmn:EndEvent'),
    ],
    [
      flow('s', 'ask'),
      flow('ask', 'g'),
      flow('g', 'big', { label: 'Big', condition: '${amount > 5000}' }),
      flow('g', 'small', { label: 'Small', default: true }),
      flow('big', 'e'),
      flow('small', 'e'),
    ]
  );
  const forms = {
    ask: createFormSpec('ask', { fields: [field('amount', { kind: 'number', label: 'Amount' })] }),
  };

  it('evaluates a flow condition on the entered value', () => {
    const big = computeWalk({
      graph: decide,
      forms,
      edits: { ask: { amount: 9000 } },
      today: TODAY,
    });
    expect(ids(big.steps)).toEqual(['s', 'ask', 'g', 'big', 'e']);
    expect(big.steps[2].decision!.reason).toBe('condition');
    const small = computeWalk({
      graph: decide,
      forms,
      edits: { ask: { amount: 100 } },
      today: TODAY,
    });
    expect(ids(small.steps)).toEqual(['s', 'ask', 'g', 'small', 'e']);
  });

  it('follows the choice a select makes when an option is named like a branch', () => {
    const g = graph(
      [
        el('s', 'bpmn:StartEvent'),
        el('ask', 'bpmn:UserTask'),
        el('g', 'bpmn:ExclusiveGateway', 'Which kind?'),
        el('a', 'bpmn:ServiceTask'),
        el('b', 'bpmn:ServiceTask'),
      ],
      [
        flow('s', 'ask'),
        flow('ask', 'g'),
        flow('g', 'a', { label: 'Annual' }),
        flow('g', 'b', { label: 'Sick' }),
      ]
    );
    const f = {
      ask: createFormSpec('ask', {
        fields: [
          field('kind', {
            kind: 'select',
            label: 'Kind',
            options: [
              { value: 'annual', label: 'Annual' },
              { value: 'sick', label: 'Sick' },
            ],
          }),
        ],
      }),
    };
    expect(ids(computeWalk({ graph: g, forms: f, today: TODAY }).steps).at(-1)).toBe('a');
    expect(
      ids(
        computeWalk({ graph: g, forms: f, edits: { ask: { kind: 'sick' } }, today: TODAY }).steps
      ).at(-1)
    ).toBe('b');
  });

  it('walks both branches of a parallel split and waits at the join', () => {
    const g = graph(
      [
        el('s', 'bpmn:StartEvent'),
        el('fork', 'bpmn:ParallelGateway'),
        el('a', 'bpmn:UserTask', 'A'),
        el('b', 'bpmn:ServiceTask', 'B'),
        el('b2', 'bpmn:ServiceTask', 'B2'),
        el('join', 'bpmn:ParallelGateway'),
        el('after', 'bpmn:ServiceTask', 'After'),
        el('e', 'bpmn:EndEvent'),
      ],
      [
        flow('s', 'fork'),
        flow('fork', 'a'),
        flow('fork', 'b'),
        flow('b', 'b2'),
        flow('a', 'join'),
        flow('b2', 'join'),
        flow('join', 'after'),
        flow('after', 'e'),
      ]
    );
    const order = ids(computeWalk({ graph: g, forms: {}, today: TODAY }).steps);
    expect(order).toEqual(['s', 'a', 'b', 'b2', 'after', 'e']);
  });

  it('stops the other queued branches of the process at a terminate end, keeping the steps already walked', () => {
    const g = graph(
      [
        el('s', 'bpmn:StartEvent'),
        el('fork', 'bpmn:ParallelGateway'),
        el('a', 'bpmn:ServiceTask', 'A'),
        { ...el('stop', 'bpmn:EndEvent'), eventDefinition: 'terminate' } as RichGraphElement,
        el('b', 'bpmn:ServiceTask', 'B'),
        el('b2', 'bpmn:ServiceTask', 'B2'),
        el('e', 'bpmn:EndEvent'),
      ],
      [
        flow('s', 'fork'),
        flow('fork', 'a'),
        flow('fork', 'b'),
        flow('a', 'stop'),
        flow('b', 'b2'),
        flow('b2', 'e'),
      ]
    );
    const { steps, unwalked } = computeWalk({ graph: g, forms: {}, today: TODAY });
    expect(ids(steps)).toEqual(['s', 'a', 'b', 'stop']);
    expect(unwalked.map((u) => u.id)).toEqual(expect.arrayContaining(['b2', 'e']));
  });

  it('lets a terminate end inside a subprocess end only the inner branches, then goes on after the subprocess', () => {
    const g = graph(
      [
        el('s', 'bpmn:StartEvent'),
        el('sub', 'bpmn:SubProcess'),
        { ...el('is', 'bpmn:StartEvent'), subprocessId: 'sub' },
        { ...el('ifork', 'bpmn:ParallelGateway'), subprocessId: 'sub' },
        { ...el('ia', 'bpmn:ServiceTask'), subprocessId: 'sub' },
        { ...el('stop', 'bpmn:EndEvent'), subprocessId: 'sub', eventDefinition: 'terminate' } as RichGraphElement,
        { ...el('ib', 'bpmn:ServiceTask'), subprocessId: 'sub' },
        { ...el('ib2', 'bpmn:ServiceTask'), subprocessId: 'sub' },
        { ...el('ie', 'bpmn:EndEvent'), subprocessId: 'sub' },
        el('after', 'bpmn:ServiceTask'),
        el('e', 'bpmn:EndEvent'),
      ],
      [
        flow('s', 'sub'),
        flow('is', 'ifork'),
        flow('ifork', 'ia'),
        flow('ifork', 'ib'),
        flow('ia', 'stop'),
        flow('ib', 'ib2'),
        flow('ib2', 'ie'),
        flow('sub', 'after'),
        flow('after', 'e'),
      ]
    );
    const { steps } = computeWalk({ graph: g, forms: {}, today: TODAY });
    expect(ids(steps)).toEqual(['s', 'sub', 'is', 'ia', 'ib', 'stop', 'after', 'e']);
  });

  it('remembers the flows into a parallel join and through the gateways before a step', () => {
    const g = graph(
      [
        el('s', 'bpmn:StartEvent'),
        el('fork', 'bpmn:ParallelGateway'),
        el('a', 'bpmn:UserTask', 'A'),
        el('b', 'bpmn:ServiceTask', 'B'),
        el('b2', 'bpmn:ServiceTask', 'B2'),
        el('join', 'bpmn:ParallelGateway'),
        el('after', 'bpmn:ServiceTask', 'After'),
        el('e', 'bpmn:EndEvent'),
      ],
      [
        flow('s', 'fork'),
        flow('fork', 'a'),
        flow('fork', 'b'),
        flow('b', 'b2'),
        flow('a', 'join'),
        flow('b2', 'join'),
        flow('join', 'after'),
        flow('after', 'e'),
      ]
    );
    const byId = (from: string, to: string) =>
      g.flows.find((f) => f.from === from && f.to === to)!.id;
    const { steps } = computeWalk({ graph: g, forms: {}, today: TODAY });
    const flowsOf = (id: string) => steps.find((s) => s.id === id)!.flowIds.sort();
    // The split is not a step: the flow into it belongs to the first steps after it.
    expect(flowsOf('a')).toEqual([byId('s', 'fork'), byId('fork', 'a')].sort());
    expect(flowsOf('b')).toEqual([byId('s', 'fork'), byId('fork', 'b')].sort());
    // The join is not a step either: every flow into it shows with the step after it.
    expect(flowsOf('after')).toEqual(
      [byId('a', 'join'), byId('b2', 'join'), byId('join', 'after')].sort()
    );
    expect(steps.find((s) => s.id === 's')!.flowIds).toEqual([]);
  });

  it('remembers the flows through an exclusive merge', () => {
    const g = graph(
      [
        el('s', 'bpmn:StartEvent'),
        el('x', 'bpmn:ExclusiveGateway'),
        el('a', 'bpmn:ServiceTask', 'A'),
        el('b', 'bpmn:ServiceTask', 'B'),
        el('m', 'bpmn:ExclusiveGateway'),
        el('e', 'bpmn:EndEvent'),
      ],
      [
        flow('s', 'x'),
        flow('x', 'a'),
        flow('x', 'b'),
        flow('a', 'm'),
        flow('b', 'm'),
        flow('m', 'e'),
      ]
    );
    const byId = (from: string, to: string) =>
      g.flows.find((f) => f.from === from && f.to === to)!.id;
    const { steps } = computeWalk({ graph: g, forms: {}, today: TODAY });
    // Only the branch taken (the first) is walked: its flow into the merge shows, the other does not.
    expect(steps.find((s) => s.id === 'e')!.flowIds.sort()).toEqual(
      [byId('a', 'm'), byId('m', 'e')].sort()
    );
  });

  it('stops at a loop instead of going round for ever', () => {
    const g = graph(
      [el('s', 'bpmn:StartEvent'), el('a', 'bpmn:UserTask'), el('b', 'bpmn:UserTask')],
      [flow('s', 'a'), flow('a', 'b'), flow('b', 'a')]
    );
    const { steps } = computeWalk({ graph: g, forms: {}, today: TODAY });
    expect(ids(steps)).toEqual(['s', 'a', 'b']);
    expect(steps.length).toBeLessThan(MAX_STEPS);
  });

  it('records where a loop goes back to, and not for a plain end', () => {
    const g = graph(
      [el('s', 'bpmn:StartEvent'), el('a', 'bpmn:UserTask', 'Fill'), el('b', 'bpmn:UserTask')],
      [flow('s', 'a'), flow('a', 'b'), flow('b', 'a')]
    );
    const { loopBack } = computeWalk({ graph: g, forms: {}, today: TODAY });
    expect(loopBack).toEqual({ id: 'a', name: 'Fill', flow: g.flows.find((f) => f.from === 'b')!.id });
    const plain = graph([el('s', 'bpmn:StartEvent'), el('e', 'bpmn:EndEvent')], [flow('s', 'e')]);
    expect(computeWalk({ graph: plain, forms: {}, today: TODAY }).loopBack).toBeUndefined();
  });

  it('starts at the first element nothing leads to when there is no start event', () => {
    const g = graph([el('a', 'bpmn:UserTask'), el('b', 'bpmn:EndEvent')], [flow('a', 'b')]);
    expect(ids(computeWalk({ graph: g, forms: {}, today: TODAY }).steps)).toEqual(['a', 'b']);
  });

  it('gives an empty graph no steps', () => {
    expect(computeWalk({ graph: graph([], []), forms: {} }).steps).toEqual([]);
  });
});

describe('evalCondition', () => {
  const data: FormValues = { amount: 7000, status: 'open', ok: true, tags: ['a'] };
  it('reads comparisons, with or without the wrapper', () => {
    expect(evalCondition('${amount > 5000}', data)).toBe(true);
    expect(evalCondition('amount <= 5000', data)).toBe(false);
    expect(evalCondition("status == 'open'", data)).toBe(true);
    expect(evalCondition('status = "closed"', data)).toBe(false);
    expect(evalCondition('status != "closed"', data)).toBe(true);
    expect(evalCondition('=amount >= 7000', data)).toBe(true);
  });
  it('joins with and, or and brackets', () => {
    expect(evalCondition('amount > 5000 && status == "open"', data)).toBe(true);
    expect(evalCondition('amount > 9000 || status == "open"', data)).toBe(true);
    expect(evalCondition('amount > 9000 and status == "open"', data)).toBe(false);
    expect(evalCondition('(amount > 9000) or (ok)', data)).toBe(true);
  });
  it('reads a yes/no value on its own', () => {
    expect(evalCondition('ok', data)).toBe(true);
    expect(evalCondition('!ok', data)).toBe(false);
  });
  it('gives up on what it cannot read or what nobody entered', () => {
    expect(evalCondition('Is it big?', data)).toBeUndefined();
    expect(evalCondition('missing > 3', data)).toBeUndefined();
    expect(evalCondition('amount > someOther', data)).toBeUndefined();
    expect(evalCondition('', data)).toBeUndefined();
    expect(evalCondition('${customFn(amount)}', data)).toBeUndefined();
  });
});

describe('edits and the collected data', () => {
  it('keeps only what differs from the sample, and never a display field', () => {
    const forms = leaveForms();
    const walk = computeWalk({ graph: leave(), forms, today: TODAY });
    const review = forms.t_review;
    const changed = { ...walk.values.t_review, approved: false, fullName: 'Someone' };
    expect(editsFrom(review, changed, walk.samples.t_review)).toEqual({ approved: false });
    expect(editsFrom(review, walk.values.t_review, walk.samples.t_review)).toEqual({});
  });

  it('lists the visible input values of the forms on the path, the last value per key', () => {
    const forms = leaveForms();
    const walk = computeWalk({ graph: leave(), forms, today: TODAY });
    const rows = collectedRows(walk.steps, forms, walk.values);
    expect(rows.map((r) => r.key)).toEqual([
      'fullName',
      'leaveType',
      'startDate',
      'endDate',
      'approved',
    ]);
    expect(rows.find((r) => r.key === 'approved')).toMatchObject({
      label: 'Approve this request?',
      value: true,
    });
  });
});

describe('the walk follows the same path as the video', () => {
  it('starts at the top-level start even when a subprocess is declared first', () => {
    const g = graph(
      [
        { ...el('sub', 'bpmn:SubProcess') },
        { ...el('is', 'bpmn:StartEvent'), subprocessId: 'sub' },
        { ...el('in', 'bpmn:ServiceTask'), subprocessId: 'sub' },
        el('s', 'bpmn:StartEvent'),
        el('T', 'bpmn:UserTask'),
      ],
      [flow('s', 'T'), flow('is', 'in')]
    );
    const { steps } = computeWalk({ graph: g, forms: {}, today: TODAY });
    expect(ids(steps)).toEqual(['s', 'T']);
  });

  it('picks the yes-labelled branch over a default flag, and the longer branch without labels', () => {
    const base = (flows: RichGraphFlow[]) =>
      graph(
        [
          el('s', 'bpmn:StartEvent'),
          el('g', 'bpmn:ExclusiveGateway'),
          el('a', 'bpmn:ServiceTask'),
          el('b', 'bpmn:ServiceTask'),
          el('b2', 'bpmn:ServiceTask'),
          el('e', 'bpmn:EndEvent'),
        ],
        [flow('s', 'g'), flow('b', 'b2'), flow('a', 'e'), flow('b2', 'e'), ...flows]
      );
    const labelled = computeWalk({
      graph: base([flow('g', 'a', { label: 'Yes' }), flow('g', 'b', { label: 'No', default: true })]),
      forms: {},
      today: TODAY,
    });
    expect(ids(labelled.steps)).toEqual(['s', 'g', 'a', 'e']);
    const plain = computeWalk({
      graph: base([flow('g', 'a', { default: true }), flow('g', 'b')]),
      forms: {},
      today: TODAY,
    });
    expect(ids(plain.steps)).toEqual(['s', 'g', 'b', 'b2', 'e']);
  });

  describe('subprocesses', () => {
    const sub = (type = 'bpmn:SubProcess', extra: Partial<RichGraphElement> = {}) =>
      graph(
        [
          el('s', 'bpmn:StartEvent'),
          { ...el('sub', type), ...extra },
          { ...el('is', 'bpmn:StartEvent'), subprocessId: 'sub' },
          { ...el('in', 'bpmn:UserTask'), subprocessId: 'sub' },
          { ...el('ie', 'bpmn:EndEvent'), subprocessId: 'sub' },
          el('after', 'bpmn:ServiceTask'),
          el('e', 'bpmn:EndEvent'),
        ],
        [
          flow('s', 'sub'),
          flow('is', 'in'),
          flow('in', 'ie'),
          flow('sub', 'after'),
          flow('after', 'e'),
        ]
      );

    it('enters the subprocess and gives its start and end the auto kind', () => {
      const { steps } = computeWalk({ graph: sub(), forms: {}, today: TODAY });
      expect(ids(steps)).toEqual(['s', 'sub', 'is', 'in', 'ie', 'after', 'e']);
      expect(steps.find((x) => x.id === 'in')!.kind).toBe('form');
      expect(steps.find((x) => x.id === 'is')!.kind).toBe('auto');
      expect(steps.find((x) => x.id === 'ie')!.kind).toBe('auto');
      expect(steps.at(-1)!.kind).toBe('end');
    });

    it('does not enter a subprocess an interrupting boundary event was taken on, and lists its inner steps as not reached', () => {
      const g = sub();
      g.elements.push({ ...el('late', 'bpmn:BoundaryEvent', 'Too late'), attachedTo: 'sub' } as RichGraphElement);
      g.elements.push(el('escalate', 'bpmn:ServiceTask', 'Escalate'));
      g.flows.push(flow('late', 'escalate'));
      const { steps, unwalked } = computeWalk({ graph: g, forms: {}, exceptions: { sub: 'late' }, today: TODAY });
      expect(ids(steps)).toEqual(['s', 'sub', 'late', 'escalate']);
      expect(unwalked.map((u) => u.id)).toEqual(expect.arrayContaining(['is', 'in', 'ie', 'after']));
    });

    it('does not enter an event subprocess', () => {
      const { steps } = computeWalk({
        graph: sub('bpmn:SubProcess', { triggeredByEvent: true }),
        forms: {},
        today: TODAY,
      });
      expect(ids(steps)).toEqual(['s', 'sub', 'after', 'e']);
    });

    it('keeps a subprocess nested past MAX_DEPTH as one step', () => {
      const g = graph(
        [
          el('s', 'bpmn:StartEvent'),
          el('a', 'bpmn:SubProcess'),
          { ...el('as', 'bpmn:StartEvent'), subprocessId: 'a' },
          { ...el('b', 'bpmn:SubProcess'), subprocessId: 'a' },
          { ...el('bs', 'bpmn:StartEvent'), subprocessId: 'b' },
          { ...el('c', 'bpmn:SubProcess'), subprocessId: 'b' },
          { ...el('cs', 'bpmn:StartEvent'), subprocessId: 'c' },
          { ...el('ce', 'bpmn:EndEvent'), subprocessId: 'c' },
          { ...el('be', 'bpmn:EndEvent'), subprocessId: 'b' },
          { ...el('ae', 'bpmn:EndEvent'), subprocessId: 'a' },
          el('e', 'bpmn:EndEvent'),
        ],
        [
          flow('s', 'a'),
          flow('as', 'b'),
          flow('bs', 'c'),
          flow('cs', 'ce'),
          flow('c', 'be'),
          flow('b', 'ae'),
          flow('a', 'e'),
        ]
      );
      const { steps } = computeWalk({ graph: g, forms: {}, today: TODAY });
      expect(ids(steps)).toEqual(['s', 'a', 'as', 'b', 'bs', 'c', 'be', 'ae', 'e']);
    });
  });

  describe('link events', () => {
    const link = (withCatch: boolean) =>
      graph(
        [
          el('s', 'bpmn:StartEvent'),
          { ...el('throw', 'bpmn:IntermediateThrowEvent'), eventDefinition: 'link', linkName: 'L' },
          ...(withCatch
            ? [
                {
                  ...el('catch', 'bpmn:IntermediateCatchEvent'),
                  eventDefinition: 'link',
                  linkName: 'L',
                } as RichGraphElement,
              ]
            : []),
          el('T', 'bpmn:UserTask'),
          el('e', 'bpmn:EndEvent'),
        ],
        [flow('s', 'throw'), ...(withCatch ? [flow('catch', 'T')] : []), flow('T', 'e')]
      );

    it('continues at the catch event after a throw', () => {
      const { steps } = computeWalk({ graph: link(true), forms: {}, today: TODAY });
      expect(ids(steps)).toEqual(['s', 'throw', 'catch', 'T', 'e']);
    });

    it('ends the walk without error when the catch is missing', () => {
      const { steps } = computeWalk({ graph: link(false), forms: {}, today: TODAY });
      expect(ids(steps)).toEqual(['s', 'throw']);
    });
  });
});

describe('boundary events, other pools and what the walk did not reach', () => {
  const withBoundary = (cancelActivity?: boolean) =>
    graph(
      [
        el('s', 'bpmn:StartEvent'),
        el('work', 'bpmn:UserTask', 'Work'),
        { ...el('late', 'bpmn:BoundaryEvent', 'Too late'), attachedTo: 'work', cancelActivity },
        el('escalate', 'bpmn:ServiceTask', 'Escalate'),
        el('e', 'bpmn:EndEvent'),
        el('e2', 'bpmn:EndEvent'),
      ],
      [
        flow('s', 'work'),
        flow('work', 'e'),
        flow('late', 'escalate'),
        flow('escalate', 'e2'),
      ]
    );

  it('lists a boundary event on its host and leaves the default walk alone', () => {
    const { steps, unwalked } = computeWalk({ graph: withBoundary(), forms: {}, today: TODAY });
    expect(ids(steps)).toEqual(['s', 'work', 'e']);
    expect(steps[1].boundaries).toEqual([
      { id: 'late', name: 'Too late', eventDefinition: undefined, interrupting: true, taken: false },
    ]);
    expect(unwalked.map((u) => u.id)).toEqual(['late', 'escalate', 'e2']);
  });

  it('drops the way on when an interrupting boundary event is taken', () => {
    const { steps } = computeWalk({
      graph: withBoundary(),
      forms: {},
      exceptions: { work: 'late' },
      today: TODAY,
    });
    expect(ids(steps)).toEqual(['s', 'work', 'late', 'escalate', 'e2']);
    expect(steps[1].boundaries![0].taken).toBe(true);
  });

  it('keeps the way on when a non-interrupting boundary event is taken', () => {
    const { steps } = computeWalk({
      graph: withBoundary(false),
      forms: {},
      exceptions: { work: 'late' },
      today: TODAY,
    });
    expect(ids(steps)).toEqual(['s', 'work', 'e', 'late', 'escalate', 'e2']);
  });

  const twoPools = (message: boolean) => {
    const g = graph(
      [
        { ...el('s', 'bpmn:StartEvent'), laneId: 'l1' },
        { ...el('ask', 'bpmn:SendTask', 'Ask'), laneId: 'l1' },
        { ...el('e', 'bpmn:EndEvent'), laneId: 'l1' },
        { ...el('s2', 'bpmn:StartEvent'), laneId: 'l2' },
        { ...el('reply', 'bpmn:ServiceTask', 'Reply'), laneId: 'l2' },
        { ...el('e2', 'bpmn:EndEvent'), laneId: 'l2' },
      ],
      [
        flow('s', 'ask'),
        flow('ask', 'e'),
        flow('s2', 'reply'),
        flow('reply', 'e2'),
        ...(message ? [flow('ask', 'reply', { id: 'm1', kind: 'message' })] : []),
      ]
    );
    return {
      ...g,
      pools: [
        { id: 'pa', name: 'A' },
        { id: 'pb', name: 'B' },
      ],
      lanes: [
        { id: 'l1', name: 'L1', order: 0, poolId: 'pa' },
        { id: 'l2', name: 'L2', order: 0, poolId: 'pb' },
      ],
    } as RichGraph;
  };

  it('hands over to the other pool along a message flow', () => {
    const { steps, unwalked } = computeWalk({ graph: twoPools(true), forms: {}, today: TODAY });
    expect(ids(steps)).toEqual(['s', 'ask', 'e', 'reply', 'e2']);
    expect(steps[3].viaFlowId).toBe('m1');
    expect(steps[3].poolId).toBe('pb');
    expect(unwalked.map((u) => u.id)).toEqual(['s2']);
  });

  it('starts a pool nothing led to at its plain start event', () => {
    const { steps, unwalked } = computeWalk({ graph: twoPools(false), forms: {}, today: TODAY });
    expect(ids(steps)).toEqual(['s', 'ask', 'e', 's2', 'reply', 'e2']);
    expect(unwalked).toEqual([]);
  });

  it('lists the branch the walk did not take', () => {
    const g = graph(
      [
        el('s', 'bpmn:StartEvent'),
        el('g', 'bpmn:ExclusiveGateway', 'Pick'),
        el('a', 'bpmn:ServiceTask', 'A'),
        el('b', 'bpmn:ServiceTask', 'B'),
        el('e', 'bpmn:EndEvent'),
      ],
      [flow('s', 'g'), flow('g', 'a'), flow('g', 'b'), flow('a', 'e'), flow('b', 'e')]
    );
    const { unwalked } = computeWalk({ graph: g, forms: {}, choices: { g: 'g_b' }, today: TODAY });
    expect(unwalked.map((u) => u.id)).toEqual(['a']);
  });

  it('keeps the leave request at ten steps and lists the rejection path as not walked', () => {
    const forms = leaveForms();
    const walk = computeWalk({ graph: leave(), forms, today: TODAY });
    expect(walk.steps).toHaveLength(10);
    expect(walk.unwalked.map((u) => u.id)).toEqual(['t_reject_mgr', 't_reject_hr', 'end_rejected']);
  });
});
