import { describe, expect, it } from 'vitest';
import { buildDiagramXml } from '@/features/bpmn/canvasSync';
import { errorsOf, validateBpmn } from '../../scripts/validate-bpmn.mjs';
import { importBpmnXml } from './bpmnImport';
import { createModdle, type ExecutionTarget } from './bpmnModdle';
import {
  fillPlaceholders,
  hasPlaceholderDecisionId,
  hasUserImplementation,
  MARKER,
  PLACEHOLDER,
  placeholderItems,
  releaseImplementation,
  stripPlaceholders,
} from './enginePlaceholders';
import { lintDefinitions } from './engineLint/engineLint';
import { withTarget } from './engineTarget';
import { extMismatches } from './extDigest';
import calledDecisionC8 from './fixtures/camunda/c8/business-rule-called-decision.bpmn?raw';
import scriptTaskC8 from './fixtures/camunda/c8/script-task.bpmn?raw';
import type { RichGraph, RichGraphElement, RichGraphFlow } from './richGraphSchema';

const now = '2026-01-01T00:00:00.000Z';
const isBlankValue = (value: unknown) => typeof value === 'string' && value.trim() === '';

const el = (id: string, type: RichGraphElement['type'], extra: Partial<RichGraphElement> = {}): RichGraphElement => ({
  id,
  type,
  name: extra.name ?? id,
  ...extra,
});
const flow = (id: string, from: string, to: string, extra: Partial<RichGraphFlow> = {}): RichGraphFlow => ({
  id,
  from,
  to,
  kind: 'sequence',
  ...extra,
});

function graph(elements: RichGraphElement[], flows: RichGraphFlow[], target: ExecutionTarget): RichGraph {
  return withTarget(
    {
      version: 1,
      description: 'd',
      meta: { createdAt: now, updatedAt: now, originalPrompt: '', editHistory: [] },
      process: { id: 'Process_1', name: 'P', kind: 'process' },
      elements,
      flows,
    },
    target,
  );
}

const only = (id: string, type: RichGraphElement['type'], extra: Partial<RichGraphElement> = {}) =>
  graph([el('S', 'bpmn:StartEvent'), el(id, type, extra), el('E', 'bpmn:EndEvent')], [flow('f1', 'S', id), flow('f2', id, 'E')], 'c7');
const retarget = (g: RichGraph, target: ExecutionTarget) => withTarget(g, target);
const elementOf = (g: RichGraph, id: string) => g.elements.find((e) => e.id === id) as RichGraphElement;

describe('process level', () => {
  it('c7: executable and a history time to live, marked', () => {
    const { graph: filled, changed } = fillPlaceholders(only('T', 'bpmn:UserTask'));
    expect(changed).toBe(true);
    expect(filled.process.ext?.props).toEqual({ isExecutable: true, 'camunda:historyTimeToLive': '180' });
    expect(JSON.stringify(filled.process.ext?.extensions)).toContain(MARKER);
  });

  it('c8: executable only', () => {
    const { graph: filled } = fillPlaceholders(retarget(only('T', 'bpmn:UserTask'), 'c8'));
    expect(filled.process.ext?.props).toEqual({ isExecutable: true });
  });

  it('keeps a history time to live the diagram already has', () => {
    const base = only('T', 'bpmn:UserTask');
    base.process.ext = { props: { isExecutable: true, 'camunda:historyTimeToLive': 'P30D' } };
    const { graph: filled, changed } = fillPlaceholders(base);
    expect(changed).toBe(false);
    expect(filled).toBe(base);
  });

  it('puts the data on each pool process, not on a black box', () => {
    const base = only('T', 'bpmn:UserTask');
    base.pools = [
      { id: 'P1', name: 'A', processId: 'proc_a' },
      { id: 'P2', name: 'B', blackBox: true },
    ];
    const { graph: filled } = fillPlaceholders(base);
    expect(filled.pools?.[0].processExt?.props?.isExecutable).toBe(true);
    expect(filled.pools?.[1].processExt).toBeUndefined();
    expect(filled.process.ext).toBeUndefined();
  });
});

describe.each([
  ['c7', 'bpmn:ServiceTask'],
  ['c7', 'bpmn:SendTask'],
  ['c7', 'bpmn:BusinessRuleTask'],
] as const)('%s %s without an implementation', (target, type) => {
  it('gets an expression, marked, and is reported', () => {
    const { graph: filled } = fillPlaceholders(retarget(only('T', type), target));
    expect(elementOf(filled, 'T').ext?.props).toEqual({ 'camunda:expression': PLACEHOLDER.c7.expression });
    expect(placeholderItems(filled)).toEqual([{ id: 'T', name: 'T', kinds: ['implementation'] }]);
  });

  it.each([
    ['camunda:class', 'com.acme.Do'],
    ['camunda:delegateExpression', '${bean}'],
    ['camunda:expression', '${mine}'],
    ['camunda:topic', 'pay'],
  ])('is not touched when it has %s', (name, value) => {
    const base = only('T', type, { ext: { props: { [name]: value } } });
    const { graph: filled } = fillPlaceholders(base);
    expect(elementOf(filled, 'T').ext).toEqual({ props: { [name]: value } });
    expect(placeholderItems(filled)).toEqual([]);
  });
});

describe.each(['bpmn:ServiceTask', 'bpmn:SendTask', 'bpmn:BusinessRuleTask'] as const)('c8 %s', (type) => {
  it('gets a job type, marked', () => {
    const { graph: filled } = fillPlaceholders(retarget(only('T', type), 'c8'));
    expect(elementOf(filled, 'T').ext?.extensions).toContainEqual({ $type: 'zeebe:TaskDefinition', type: 'placeholder' });
    expect(placeholderItems(filled)).toHaveLength(1);
  });

  it('keeps its own job type', () => {
    const base = retarget(only('T', type, { ext: { extensions: [{ $type: 'zeebe:TaskDefinition', type: 'pay' }] } }), 'c8');
    expect(placeholderItems(fillPlaceholders(base).graph)).toEqual([]);
    expect(elementOf(fillPlaceholders(base).graph, 'T').ext?.extensions).toEqual([{ $type: 'zeebe:TaskDefinition', type: 'pay' }]);
  });
});

describe('script task', () => {
  it('c7: a JUEL script, in the first-class fields and not in ext', () => {
    const { graph: filled } = fillPlaceholders(only('T', 'bpmn:ScriptTask'));
    const task = elementOf(filled, 'T');
    expect(task).toMatchObject({ scriptFormat: 'juel', script: '${true}' });
    expect(task.ext?.props).toBeUndefined();
    expect(placeholderItems(filled)).toEqual([{ id: 'T', name: 'T', kinds: ['script', 'scriptFormat'] }]);
  });

  it('c7: keeps a declared script format and a body', () => {
    const withFormat = only('T', 'bpmn:ScriptTask', { scriptFormat: 'groovy' });
    const formatted = fillPlaceholders(withFormat).graph;
    expect(elementOf(formatted, 'T')).toMatchObject({ scriptFormat: 'groovy', script: 'true' });
    // The language was the user's: it stays when the placeholder body leaves.
    expect(elementOf(stripPlaceholders(formatted), 'T')).toEqual(withFormat.elements[1]);
    const withBody = only('T', 'bpmn:ScriptTask', { scriptFormat: 'groovy', script: 'x = 1' });
    expect(elementOf(fillPlaceholders(withBody).graph, 'T')).toMatchObject({ scriptFormat: 'groovy', script: 'x = 1' });
    expect(placeholderItems(fillPlaceholders(withBody).graph)).toEqual([]);
  });

  it('c7: a script the model wrote over the placeholder is its own and stays', () => {
    const filled = fillPlaceholders(only('T', 'bpmn:ScriptTask')).graph;
    const edited: RichGraph = {
      ...filled,
      elements: filled.elements.map((e) => (e.id === 'T' ? { ...e, script: 'x = 1', scriptFormat: 'javascript' } : e)),
    };
    expect(placeholderItems(edited)).toEqual([]);
    expect(elementOf(stripPlaceholders(edited), 'T')).toMatchObject({ script: 'x = 1', scriptFormat: 'javascript' });
    expect(fillPlaceholders(edited).changed).toBe(false);
  });

  it('c7: a script the model deleted is filled again, once', () => {
    const filled = fillPlaceholders(only('T', 'bpmn:ScriptTask')).graph;
    const emptied: RichGraph = {
      ...filled,
      elements: filled.elements.map((e) => {
        if (e.id !== 'T') return e;
        const { script: _script, scriptFormat: _format, ...rest } = e;
        void _script;
        void _format;
        return rest;
      }),
    };
    const again = fillPlaceholders(emptied);
    expect(again.changed).toBe(true);
    expect(elementOf(again.graph, 'T')).toEqual(elementOf(filled, 'T'));
    expect(fillPlaceholders(again.graph).changed).toBe(false);
  });

  it('c8: a FEEL script that does not wait for a worker', () => {
    const { graph: filled } = fillPlaceholders(retarget(only('T', 'bpmn:ScriptTask'), 'c8'));
    expect(elementOf(filled, 'T').ext?.extensions).toContainEqual({
      $type: 'zeebe:Script',
      expression: '=true',
      resultVariable: 'placeholderResult',
    });
  });

  it('c8: a job-worker script task is left alone', () => {
    const base = retarget(only('T', 'bpmn:ScriptTask', { ext: { extensions: [{ $type: 'zeebe:TaskDefinition', type: 'js' }] } }), 'c8');
    expect(placeholderItems(fillPlaceholders(base).graph)).toEqual([]);
  });
});

describe('gateway branches', () => {
  const gateway = (target: ExecutionTarget, flows: RichGraphFlow[]) =>
    graph(
      [el('S', 'bpmn:StartEvent'), el('G', 'bpmn:ExclusiveGateway'), el('A', 'bpmn:UserTask'), el('B', 'bpmn:UserTask'), el('C', 'bpmn:UserTask')],
      [flow('f0', 'S', 'G'), ...flows],
      target,
    );
  const branches = (extra: Partial<RichGraphFlow>[] = []) => [
    flow('fa', 'G', 'A', extra[0]),
    flow('fb', 'G', 'B', extra[1]),
    flow('fc', 'G', 'C', extra[2]),
  ];

  it.each([
    ['c7', '${false}'],
    ['c8', '=false'],
  ] as const)('%s: the last bare branch is the default, the others never fire', (target, condition) => {
    const { graph: filled } = fillPlaceholders(gateway(target, branches()));
    const byId = Object.fromEntries(filled.flows.map((f) => [f.id, f]));
    expect(byId.fc.default).toBe(true);
    expect(byId.fa.condition).toBe(condition);
    expect(byId.fb.condition).toBe(condition);
    expect(byId.fc.condition).toBeUndefined();
    expect(placeholderItems(filled)).toEqual([{ id: 'G', name: 'G', kinds: ['condition', 'default'] }]);
  });

  it('keeps an existing default and a condition the user wrote', () => {
    const { graph: filled } = fillPlaceholders(gateway('c7', branches([{ condition: '${x > 1}' }, { default: true }, {}])));
    const byId = Object.fromEntries(filled.flows.map((f) => [f.id, f]));
    expect(byId.fa.condition).toBe('${x > 1}');
    expect(byId.fb.default).toBe(true);
    expect(byId.fb.condition).toBeUndefined();
    expect(byId.fc.condition).toBe('${false}');
  });

  it('leaves a fully conditioned gateway and a single outgoing flow alone', () => {
    const done = gateway('c7', branches([{ condition: '${a}' }, { condition: '${b}' }, { default: true }]));
    expect(placeholderItems(fillPlaceholders(done).graph)).toEqual([]);
    const single = graph([el('S', 'bpmn:StartEvent'), el('G', 'bpmn:ExclusiveGateway'), el('A', 'bpmn:UserTask')], [flow('f0', 'S', 'G'), flow('fa', 'G', 'A')], 'c7');
    expect(fillPlaceholders(single).graph.flows.find((f) => f.id === 'fa')).toEqual(flow('fa', 'G', 'A'));
  });

  it('does not touch a parallel gateway', () => {
    const base = gateway('c7', branches());
    base.elements = base.elements.map((e) => (e.id === 'G' ? { ...e, type: 'bpmn:ParallelGateway' } : e));
    expect(fillPlaceholders(base).graph.flows.every((f) => f.condition === undefined && f.default === undefined)).toBe(true);
  });
});

describe('timer', () => {
  it.each(['c7', 'c8'] as const)('%s: PT1M when the timer has no definition, and not otherwise', (target) => {
    const empty = retarget(only('T', 'bpmn:IntermediateCatchEvent', { eventDefinition: 'timer' }), target);
    expect(elementOf(fillPlaceholders(empty).graph, 'T').timer).toEqual({ type: 'duration', value: 'PT1M' });
    const set = retarget(only('T', 'bpmn:IntermediateCatchEvent', { eventDefinition: 'timer', timer: { type: 'cycle', value: 'R3/PT10M' } }), target);
    expect(elementOf(fillPlaceholders(set).graph, 'T').timer).toEqual({ type: 'cycle', value: 'R3/PT10M' });
    expect(placeholderItems(fillPlaceholders(set).graph)).toEqual([]);
  });
});

describe('messages, errors, escalations and signals', () => {
  it.each([
    ['message', 'messages'],
    ['error', 'errors'],
    ['escalation', 'escalations'],
    ['signal', 'signals'],
  ] as const)('a %s event without a reference gets a first-class root named after it', (kind, list) => {
    const base = retarget(only('T', 'bpmn:IntermediateCatchEvent', { name: 'Payment Received', eventDefinition: kind }), 'c7');
    const { graph: filled } = fillPlaceholders(base);
    const root = filled[list]?.[0];
    expect(root).toMatchObject({ id: expect.any(String), name: 'Payment Received' });
    expect(filled[list]).toHaveLength(1);
    expect(filled.definitions).toBeUndefined();
    expect(elementOf(filled, 'T').ref).toBe(root?.id);
    expect(elementOf(filled, 'T').ext?.nested?.['eventDefinitions[0]']).toBeUndefined();
    expect(placeholderItems(filled)).toEqual([{ id: 'T', name: 'Payment Received', kinds: [kind] }]);
  });

  it('error and escalation roots carry a code, the others none', () => {
    const error = fillPlaceholders(only('T', 'bpmn:BoundaryEvent', { name: 'Card Declined', eventDefinition: 'error' })).graph;
    expect(error.errors?.[0]).toMatchObject({ code: 'Card_Declined' });
    const escalation = fillPlaceholders(only('T', 'bpmn:BoundaryEvent', { name: 'Too Slow', eventDefinition: 'escalation' })).graph;
    expect(escalation.escalations?.[0]).toMatchObject({ code: 'Too_Slow' });
    const message = fillPlaceholders(only('T', 'bpmn:IntermediateCatchEvent', { name: 'Reply', eventDefinition: 'message' })).graph;
    expect(message.messages?.[0]).not.toHaveProperty('code');
  });

  it('a receive task gets its message too', () => {
    const { graph: filled } = fillPlaceholders(only('T', 'bpmn:ReceiveTask', { name: 'Wait for reply' }));
    expect(filled.messages?.[0]).toMatchObject({ name: 'Wait for reply' });
    expect(elementOf(filled, 'T').ref).toBe(filled.messages?.[0].id);
    expect(elementOf(filled, 'T').ext?.props).toBeUndefined();
  });

  it('two events with the same name share one root', () => {
    const base = graph(
      [el('S', 'bpmn:StartEvent'), el('A', 'bpmn:IntermediateThrowEvent', { name: 'Ping', eventDefinition: 'signal' }), el('B', 'bpmn:IntermediateCatchEvent', { name: 'Ping', eventDefinition: 'signal' })],
      [flow('f1', 'S', 'A'), flow('f2', 'A', 'B')],
      'c7',
    );
    expect(fillPlaceholders(base).graph.signals).toHaveLength(1);
  });

  it('a new root id never collides with an id the diagram has', () => {
    const base = retarget(only('T', 'bpmn:IntermediateCatchEvent', { name: 'Reply', eventDefinition: 'message' }), 'c7');
    base.errors = [{ id: 'Message_T', name: 'Taken' }];
    const { graph: filled } = fillPlaceholders(base);
    expect(filled.messages?.[0].id).toBe('Message_T_2');
  });

  it('keeps a reference the diagram already has', () => {
    const base = retarget(only('T', 'bpmn:IntermediateCatchEvent', { eventDefinition: 'message', ref: 'Message_x' }), 'c7');
    base.messages = [{ id: 'Message_x', name: 'x' }];
    expect(placeholderItems(fillPlaceholders(base).graph)).toEqual([]);
    expect(fillPlaceholders(base).graph.messages).toHaveLength(1);
  });

  it('reuses a root with the same name that nothing points at, and strip leaves it', () => {
    const base = retarget(only('T', 'bpmn:IntermediateCatchEvent', { name: 'Reply', eventDefinition: 'message' }), 'c7');
    base.messages = [{ id: 'Message_mine', name: 'Reply' }];
    const filled = fillPlaceholders(base).graph;
    expect(filled.messages).toEqual([{ id: 'Message_mine', name: 'Reply' }]);
    expect(elementOf(filled, 'T').ref).toBe('Message_mine');
    expect(stripPlaceholders(filled)).toEqual(base);
  });

  it('a root the model renamed or recoded is its own: not a placeholder, not stripped', () => {
    const filled = fillPlaceholders(
      retarget(only('T', 'bpmn:BoundaryEvent', { name: 'Card Declined', eventDefinition: 'error' }), 'c7'),
    ).graph;
    for (const edit of [{ name: 'Payment failed' }, { code: 'E42' }]) {
      const edited: RichGraph = { ...filled, errors: filled.errors?.map((root) => ({ ...root, ...edit })) };
      expect(placeholderItems(edited)).toEqual([]);
      const stripped = stripPlaceholders(edited);
      expect(stripped.errors).toEqual(edited.errors);
      expect(elementOf(stripped, 'T').ref).toBe(edited.errors?.[0].id);
      expect(fillPlaceholders(edited).graph.errors).toEqual(edited.errors);
    }
  });

  it('a reference the model pointed elsewhere is its own', () => {
    const filled = fillPlaceholders(
      retarget(only('T', 'bpmn:IntermediateCatchEvent', { name: 'Reply', eventDefinition: 'message' }), 'c7'),
    ).graph;
    const edited: RichGraph = {
      ...filled,
      messages: [...(filled.messages ?? []), { id: 'Message_real', name: 'Order paid' }],
      elements: filled.elements.map((e) => (e.id === 'T' ? { ...e, ref: 'Message_real' } : e)),
    };
    expect(placeholderItems(edited)).toEqual([]);
    expect(elementOf(stripPlaceholders(edited), 'T').ref).toBe('Message_real');
  });

  it('a reference the model removed is made again, with the same root, once', () => {
    const filled = fillPlaceholders(
      retarget(only('T', 'bpmn:IntermediateCatchEvent', { name: 'Reply', eventDefinition: 'message' }), 'c7'),
    ).graph;
    const edited: RichGraph = {
      ...filled,
      elements: filled.elements.map((e) => {
        if (e.id !== 'T') return e;
        const { ref: _ref, ...rest } = e;
        void _ref;
        return rest;
      }),
    };
    const again = fillPlaceholders(edited);
    expect(again.graph.messages).toEqual(filled.messages);
    expect(elementOf(again.graph, 'T').ref).toBe(filled.messages?.[0].id);
    expect(fillPlaceholders(again.graph).changed).toBe(false);
    expect(stripPlaceholders(again.graph)).toEqual(stripPlaceholders(filled));
  });

  it('a root the model removed along with the reference is made again', () => {
    const filled = fillPlaceholders(
      retarget(only('T', 'bpmn:IntermediateCatchEvent', { name: 'Reply', eventDefinition: 'message' }), 'c7'),
    ).graph;
    const { messages: _messages, ...rest } = filled;
    void _messages;
    const edited: RichGraph = {
      ...rest,
      elements: filled.elements.map((e) => {
        if (e.id !== 'T') return e;
        const { ref: _ref, ...others } = e;
        void _ref;
        return others;
      }),
    };
    const again = fillPlaceholders(edited).graph;
    expect(again.messages).toEqual(filled.messages);
    expect(fillPlaceholders(again).changed).toBe(false);
  });

  it('strip takes a shared root away only when nothing else points at it', () => {
    const base = graph(
      [
        el('S', 'bpmn:StartEvent'),
        el('A', 'bpmn:IntermediateThrowEvent', { name: 'Ping', eventDefinition: 'signal' }),
        el('B', 'bpmn:IntermediateCatchEvent', { name: 'Ping', eventDefinition: 'signal' }),
      ],
      [flow('f1', 'S', 'A'), flow('f2', 'A', 'B')],
      'c7',
    );
    const filled = fillPlaceholders(base).graph;
    expect(stripPlaceholders(filled)).toEqual(base);
    // B points at the root on its own now (another token owner), so the root stays for it.
    const edited: RichGraph = {
      ...filled,
      elements: filled.elements.map((e) => {
        if (e.id !== 'B') return e;
        const { ext: _ext, ...rest } = e;
        void _ext;
        return rest;
      }),
    };
    const stripped = stripPlaceholders(edited);
    expect(elementOf(stripped, 'A').ref).toBeUndefined();
    expect(elementOf(stripped, 'B').ref).toBe(filled.signals?.[0].id);
    expect(stripped.signals).toEqual(filled.signals);
  });

  it('a message flow that carries the root keeps it when the event reference is stripped', () => {
    const filled = fillPlaceholders(
      retarget(only('T', 'bpmn:IntermediateCatchEvent', { name: 'Reply', eventDefinition: 'message' }), 'c7'),
    ).graph;
    const id = filled.messages?.[0].id as string;
    const carried: RichGraph = { ...filled, flows: [...filled.flows, flow('mf', 'T', 'E', { kind: 'message', ref: id })] };
    expect(stripPlaceholders(carried).messages?.map((r) => r.id)).toEqual([id]);
  });

  it('c8: a correlation key on the message root, but none for a start event of the process', () => {
    const catching = retarget(only('T', 'bpmn:IntermediateCatchEvent', { eventDefinition: 'message' }), 'c8');
    const filled = fillPlaceholders(catching).graph;
    expect(filled.messages?.[0].ext?.extensions).toEqual([
      { $type: 'zeebe:Subscription', correlationKey: '="placeholder"' },
    ]);
    expect(placeholderItems(filled)).toEqual([{ id: 'T', name: 'T', kinds: ['message'] }]);
    const start = retarget(only('S2', 'bpmn:StartEvent', { eventDefinition: 'message' }), 'c8');
    expect(fillPlaceholders(start).graph.messages?.[0].ext).toBeUndefined();
  });

  it('c8: a correlation key the diagram has is kept', () => {
    const base = retarget(only('T', 'bpmn:IntermediateCatchEvent', { eventDefinition: 'message', ref: 'Message_x' }), 'c8');
    base.messages = [{ id: 'Message_x', name: 'x', ext: { extensions: [{ $type: 'zeebe:Subscription', correlationKey: '=orderId' }] } }];
    expect(placeholderItems(fillPlaceholders(base).graph)).toEqual([]);
    expect(fillPlaceholders(base).graph.messages).toEqual(base.messages);
  });

  it('a throwing message event needs an implementation', () => {
    const c7 = fillPlaceholders(only('T', 'bpmn:IntermediateThrowEvent', { eventDefinition: 'message' })).graph;
    expect(elementOf(c7, 'T').ext?.nested?.['eventDefinitions[0]']?.props?.['camunda:expression']).toBe('${true}');
    const c8 = fillPlaceholders(retarget(only('T', 'bpmn:IntermediateThrowEvent', { eventDefinition: 'message' }), 'c8')).graph;
    expect(elementOf(c8, 'T').ext?.extensions).toContainEqual({ $type: 'zeebe:TaskDefinition', type: 'placeholder' });
  });

  it('the root and its reference are written as standard BPMN, the marker beside them', async () => {
    const filled = fillPlaceholders(
      retarget(only('T', 'bpmn:IntermediateCatchEvent', { name: 'Payment Received', eventDefinition: 'message' }), 'c7'),
    ).graph;
    const { xml } = await buildDiagramXml(filled);
    expect(xml).toContain('<bpmn:message id="Message_T" name="Payment Received"');
    expect(xml).toContain('messageRef="Message_T"');
    expect(xml).toContain(MARKER);
  });
});

describe('plain BPMN and idempotence', () => {
  const rich = (target: ExecutionTarget) =>
    graph(
      [
        el('S', 'bpmn:StartEvent'),
        el('Svc', 'bpmn:ServiceTask'),
        el('Scr', 'bpmn:ScriptTask'),
        el('G', 'bpmn:ExclusiveGateway'),
        el('Tm', 'bpmn:IntermediateCatchEvent', { eventDefinition: 'timer' }),
        el('Msg', 'bpmn:IntermediateCatchEvent', { name: 'Reply', eventDefinition: 'message' }),
        el('End', 'bpmn:EndEvent'),
        el('End2', 'bpmn:EndEvent', { name: 'Failed', eventDefinition: 'error' }),
      ],
      [flow('f1', 'S', 'Svc'), flow('f2', 'Svc', 'Scr'), flow('f3', 'Scr', 'G'), flow('f4', 'G', 'Tm'), flow('f5', 'G', 'Msg'), flow('f6', 'Tm', 'End'), flow('f7', 'Msg', 'End2')],
      target,
    );

  it('never touches a plain diagram, even one with empty fields', () => {
    const plain = rich('none');
    expect(fillPlaceholders(plain)).toEqual({ graph: plain, changed: false });
    expect(placeholderItems(plain)).toEqual([]);
    expect(stripPlaceholders(plain)).toBe(plain);
  });

  it.each(['c7', 'c8'] as const)('%s: a second pass changes nothing', (target) => {
    const once = fillPlaceholders(rich(target)).graph;
    const twice = fillPlaceholders(once);
    expect(twice.changed).toBe(false);
    expect(twice.graph).toBe(once);
  });

  it.each(['c7', 'c8'] as const)('%s: strip is the inverse of fill', (target) => {
    const base = rich(target);
    const filled = fillPlaceholders(base).graph;
    expect(placeholderItems(filled).length).toBeGreaterThan(0);
    expect(stripPlaceholders(filled)).toEqual(base);
  });

  it('a replaced value stops counting and is not stripped', () => {
    const filled = fillPlaceholders(rich('c7')).graph;
    const edited: RichGraph = {
      ...filled,
      elements: filled.elements.map((e) => (e.id === 'Svc' ? { ...e, ext: { ...e.ext, props: { 'camunda:expression': '${real}' } } } : e)),
    };
    expect(placeholderItems(edited).map((i) => i.id)).not.toContain('Svc');
    expect(elementOf(stripPlaceholders(edited), 'Svc').ext?.props).toEqual({ 'camunda:expression': '${real}' });
    // A later pass does not put the placeholder back over the user's value.
    expect(elementOf(fillPlaceholders(edited).graph, 'Svc').ext?.props).toEqual({ 'camunda:expression': '${real}' });
  });

  it('does not change what the model or the layout sees beyond the filled fields', () => {
    const base = rich('c7');
    const filled = fillPlaceholders(base).graph;
    expect(filled.elements.map((e) => [e.id, e.type, e.name])).toEqual(base.elements.map((e) => [e.id, e.type, e.name]));
    expect(filled.flows.map((f) => [f.id, f.from, f.to])).toEqual(base.flows.map((f) => [f.id, f.from, f.to]));
  });
});

describe('the filled diagram through an export and an import', () => {
  const withRoots = (target: ExecutionTarget) =>
    graph(
      [
        el('S', 'bpmn:StartEvent'),
        el('Scr', 'bpmn:ScriptTask', { name: 'Compute' }),
        el('Msg', 'bpmn:IntermediateCatchEvent', { name: 'Reply', eventDefinition: 'message' }),
        el('Rcv', 'bpmn:ReceiveTask', { name: 'Await answer' }),
        el('Esc', 'bpmn:IntermediateThrowEvent', { name: 'Escalate', eventDefinition: 'escalation' }),
        el('End', 'bpmn:EndEvent', { name: 'Rejected', eventDefinition: 'error' }),
      ],
      [flow('f1', 'S', 'Scr'), flow('f2', 'Scr', 'Msg'), flow('f3', 'Msg', 'Rcv'), flow('f4', 'Rcv', 'Esc'), flow('f5', 'Esc', 'End')],
      target,
    );

  it.each(['c7', 'c8'] as const)('%s: the roots, references, script, marker and engine data come back the same', async (target) => {
    const filled = fillPlaceholders(withRoots(target)).graph;
    const { xml } = await buildDiagramXml(filled);
    const { graph: imported } = await importBpmnXml(xml);
    // The exporter adds its own namespaces and attributes to the document (docAttrs); nothing else may differ.
    const notDocument = (owners: string[]) => owners.filter((owner) => owner !== 'engine data docAttrs');
    expect(notDocument(extMismatches(imported, filled))).toEqual([]);
    expect(imported.messages).toEqual(filled.messages);
    expect(imported.errors).toEqual(filled.errors);
    expect(imported.escalations).toEqual(filled.escalations);
    expect(imported.elements.map((e) => [e.id, e.ref, e.script, e.scriptFormat])).toEqual(
      filled.elements.map((e) => [e.id, e.ref, e.script, e.scriptFormat]),
    );
    expect(placeholderItems(imported)).toEqual(placeholderItems(filled));
    expect(placeholderItems(imported).length).toBeGreaterThan(0);
    // Importing it fills nothing more, and stripping the imported graph matches stripping the original.
    expect(fillPlaceholders(imported).changed).toBe(false);
    expect(notDocument(extMismatches(stripPlaceholders(imported), stripPlaceholders(filled)))).toEqual([]);
  });
});

describe('the filled diagram deploys-clean against camunda-compat', () => {
  const full = (target: ExecutionTarget) =>
    graph(
      [
        el('S', 'bpmn:StartEvent'),
        el('Svc', 'bpmn:ServiceTask', { name: 'Charge card' }),
        el('Snd', 'bpmn:SendTask', { name: 'Send receipt' }),
        el('Brt', 'bpmn:BusinessRuleTask', { name: 'Score risk' }),
        el('Scr', 'bpmn:ScriptTask', { name: 'Compute' }),
        el('G', 'bpmn:ExclusiveGateway', { name: 'Ok?' }),
        el('Tm', 'bpmn:IntermediateCatchEvent', { name: 'Wait', eventDefinition: 'timer' }),
        el('Msg', 'bpmn:IntermediateCatchEvent', { name: 'Reply', eventDefinition: 'message' }),
        el('Rcv', 'bpmn:ReceiveTask', { name: 'Await answer' }),
        el('Thr', 'bpmn:IntermediateThrowEvent', { name: 'Notify', eventDefinition: 'message' }),
        el('Sig', 'bpmn:IntermediateCatchEvent', { name: 'Go', eventDefinition: 'signal' }),
        el('Esc', 'bpmn:IntermediateThrowEvent', { name: 'Escalate', eventDefinition: 'escalation' }),
        el('End', 'bpmn:EndEvent', { name: 'Done' }),
        el('Fail', 'bpmn:EndEvent', { name: 'Rejected', eventDefinition: 'error' }),
      ],
      [
        flow('f01', 'S', 'Svc'),
        flow('f02', 'Svc', 'Snd'),
        flow('f03', 'Snd', 'Brt'),
        flow('f04', 'Brt', 'Scr'),
        flow('f05', 'Scr', 'G'),
        flow('f06', 'G', 'Tm', { label: 'Wait' }),
        flow('f07', 'G', 'Fail', { label: 'No' }),
        flow('f08', 'Tm', 'Msg'),
        flow('f09', 'Msg', 'Rcv'),
        flow('f10', 'Rcv', 'Thr'),
        flow('f11', 'Thr', 'Sig'),
        flow('f12', 'Sig', 'Esc'),
        flow('f13', 'Esc', 'End'),
      ],
      target,
    );

  it.each(['c7', 'c8'] as const)('%s: clean with the placeholders, not without', async (target) => {
    const filled = await buildDiagramXml(fillPlaceholders(full(target)).graph);
    const clean = await validateBpmn(filled.xml);
    expect(clean.target).toBe(target);
    expect(errorsOf(clean)).toEqual([]);

    expect(filled.xml).toContain('isExecutable="true"');
    const bare = await buildDiagramXml(full(target));
    expect(bare.xml).not.toContain('isExecutable="true"');
    // The Camunda 7 rules cannot see a missing implementation (the engine rejects it at deploy);
    // the Camunda 8 rules can.
    if (target === 'c8') {
      const result = await validateBpmn(bare.xml, { xsd: false });
      expect(result.lint.some((l) => l.category === 'error')).toBe(true);
    }
  });
});

describe('extensions that exist but are empty', () => {
  const ext = (...extensions: Record<string, unknown>[]) => ({ ext: { extensions } as RichGraphElement['ext'] });
  const entry = (g: RichGraph, id: string, type: string) => elementOf(g, id).ext?.extensions?.find((e) => e.$type === type);
  const kindsOf = (g: RichGraph, id: string) => placeholderItems(g).find((i) => i.id === id)?.kinds;
  const roundTrips = (g: RichGraph) => {
    const filled = fillPlaceholders(g).graph;
    expect(fillPlaceholders(filled).changed).toBe(false);
    expect(stripPlaceholders(filled)).toEqual(g);
  };

  describe('c8', () => {
    it('an empty zeebe:script is filled, a result name of the user stays', () => {
      const empty = retarget(only('T', 'bpmn:ScriptTask', ext({ $type: 'zeebe:Script' })), 'c8');
      expect(entry(fillPlaceholders(empty).graph, 'T', 'zeebe:Script')).toEqual({
        $type: 'zeebe:Script',
        expression: '=true',
        resultVariable: 'placeholderResult',
      });
      expect(JSON.stringify(elementOf(fillPlaceholders(empty).graph, 'T').ext)).toContain('script.expression;script.resultVariable');
      roundTrips(empty);

      const partial = retarget(only('T', 'bpmn:ScriptTask', ext({ $type: 'zeebe:Script', resultVariable: 'myVar' })), 'c8');
      const filled = fillPlaceholders(partial).graph;
      expect(entry(filled, 'T', 'zeebe:Script')).toEqual({ $type: 'zeebe:Script', resultVariable: 'myVar', expression: '=true' });
      expect(kindsOf(filled, 'T')).toEqual(['script']);
      roundTrips(partial);
    });

    it('an empty zeebe:calledDecision is filled in place, the result name of the user stays', () => {
      const empty = retarget(only('T', 'bpmn:BusinessRuleTask', ext({ $type: 'zeebe:CalledDecision' })), 'c8');
      expect(entry(fillPlaceholders(empty).graph, 'T', 'zeebe:CalledDecision')).toEqual({
        $type: 'zeebe:CalledDecision',
        decisionId: 'placeholder',
        resultVariable: 'placeholderResult',
      });
      roundTrips(empty);
      const partial = retarget(only('T', 'bpmn:BusinessRuleTask', ext({ $type: 'zeebe:CalledDecision', resultVariable: 'mine' })), 'c8');
      expect(entry(fillPlaceholders(partial).graph, 'T', 'zeebe:CalledDecision')).toEqual({
        $type: 'zeebe:CalledDecision',
        resultVariable: 'mine',
        decisionId: 'placeholder',
      });
      roundTrips(partial);
      const done = retarget(only('T', 'bpmn:BusinessRuleTask', ext({ $type: 'zeebe:CalledDecision', decisionId: 'd', resultVariable: 'r' })), 'c8');
      expect(placeholderItems(fillPlaceholders(done).graph)).toEqual([]);
      expect(entry(fillPlaceholders(done).graph, 'T', 'zeebe:CalledDecision')).toEqual({ $type: 'zeebe:CalledDecision', decisionId: 'd', resultVariable: 'r' });
    });

    it.each([
      ['a service task', 'bpmn:ServiceTask', {}],
      ['a script task run by a worker', 'bpmn:ScriptTask', {}],
      ['a throwing message event', 'bpmn:IntermediateThrowEvent', { eventDefinition: 'message' }],
    ] as const)('a task definition without a type, on %s, gets a type and keeps its retries', (_n, type, extra) => {
      const base = retarget(only('T', type, { ...extra, ...ext({ $type: 'zeebe:TaskDefinition', retries: '5' }) }), 'c8');
      const filled = fillPlaceholders(base).graph;
      expect(entry(filled, 'T', 'zeebe:TaskDefinition')).toEqual({ $type: 'zeebe:TaskDefinition', retries: '5', type: 'placeholder' });
      expect(kindsOf(filled, 'T')).toContain('implementation');
      roundTrips(base);
    });

    it('strip takes out the filled attribute only, so a value of the user stays', () => {
      const base = retarget(only('T', 'bpmn:ServiceTask', ext({ $type: 'zeebe:TaskDefinition', retries: '5' })), 'c8');
      const stripped = stripPlaceholders(fillPlaceholders(base).graph);
      expect(entry(stripped, 'T', 'zeebe:TaskDefinition')).toEqual({ $type: 'zeebe:TaskDefinition', retries: '5' });
    });

    it('a type the user wrote over the placeholder is not touched again and not stripped', () => {
      const filled = fillPlaceholders(retarget(only('T', 'bpmn:ServiceTask', ext({ $type: 'zeebe:TaskDefinition' })), 'c8')).graph;
      const edited: RichGraph = {
        ...filled,
        elements: filled.elements.map((e) =>
          e.id === 'T' ? { ...e, ext: { ...e.ext, extensions: e.ext?.extensions?.map((x) => (x.$type === 'zeebe:TaskDefinition' ? { ...x, type: 'pay' } : x)) } } : e,
        ),
      };
      expect(placeholderItems(edited)).toEqual([]);
      expect(entry(stripPlaceholders(edited), 'T', 'zeebe:TaskDefinition')).toEqual({ $type: 'zeebe:TaskDefinition', type: 'pay' });
      expect(fillPlaceholders(edited).changed).toBe(false);
    });

    it('a whitespace-only value counts as empty', () => {
      const script = retarget(only('T', 'bpmn:ScriptTask', ext({ $type: 'zeebe:Script', expression: '  ', resultVariable: ' ' })), 'c8');
      expect(entry(fillPlaceholders(script).graph, 'T', 'zeebe:Script')).toMatchObject({ expression: '=true', resultVariable: 'placeholderResult' });
    });
  });

  describe('c7', () => {
    it('an external task without a topic gets one; a class of the user is not touched', () => {
      const base = only('T', 'bpmn:ServiceTask', { ext: { props: { 'camunda:type': 'external' } } });
      const filled = fillPlaceholders(base).graph;
      expect(elementOf(filled, 'T').ext?.props).toEqual({ 'camunda:type': 'external', 'camunda:topic': 'placeholder' });
      expect(kindsOf(filled, 'T')).toEqual(['implementation']);
      roundTrips(base);
      const blank = only('T', 'bpmn:ServiceTask', { ext: { props: { 'camunda:type': 'external', 'camunda:topic': '  ', 'camunda:class': 'com.acme.Do' } } });
      expect(elementOf(fillPlaceholders(blank).graph, 'T').ext?.props).toEqual({
        'camunda:type': 'external',
        'camunda:topic': 'placeholder',
        'camunda:class': 'com.acme.Do',
      });
      const own = only('T', 'bpmn:ServiceTask', { ext: { props: { 'camunda:type': 'external', 'camunda:topic': 'pay' } } });
      expect(elementOf(fillPlaceholders(own).graph, 'T').ext?.props).toEqual({ 'camunda:type': 'external', 'camunda:topic': 'pay' });
      expect(placeholderItems(fillPlaceholders(own).graph)).toEqual([]);
    });

    it('a throwing message event with an external type and no topic gets a topic', () => {
      const base = only('T', 'bpmn:IntermediateThrowEvent', {
        eventDefinition: 'message',
        ext: { nested: { 'eventDefinitions[0]': { props: { 'camunda:type': 'external' } } } },
      });
      const filled = fillPlaceholders(base).graph;
      expect(elementOf(filled, 'T').ext?.nested?.['eventDefinitions[0]']?.props).toEqual({
        'camunda:type': 'external',
        'camunda:topic': 'placeholder',
      });
      roundTrips(base);
    });

    it('whitespace counts as empty: an expression, a script body, a history time to live, a condition, a timer', () => {
      const svc = only('T', 'bpmn:ServiceTask', { ext: { props: { 'camunda:expression': '  ' } } });
      expect(elementOf(fillPlaceholders(svc).graph, 'T').ext?.props).toEqual({ 'camunda:expression': '${true}' });
      const scr = only('T', 'bpmn:ScriptTask', { script: '  ', scriptFormat: 'juel' });
      expect(elementOf(fillPlaceholders(scr).graph, 'T')).toMatchObject({ script: '${true}', scriptFormat: 'juel' });
      const proc = only('T', 'bpmn:UserTask');
      proc.process.ext = { props: { isExecutable: true, 'camunda:historyTimeToLive': ' ' } };
      expect(fillPlaceholders(proc).graph.process.ext?.props?.['camunda:historyTimeToLive']).toBe('180');
      const tm = only('T', 'bpmn:IntermediateCatchEvent', { eventDefinition: 'timer', timer: { type: 'cycle', value: ' ' } });
      expect(elementOf(fillPlaceholders(tm).graph, 'T').timer).toEqual({ type: 'cycle', value: 'R/PT1M' });
      const gw = graph(
        [el('S', 'bpmn:StartEvent'), el('G', 'bpmn:ExclusiveGateway'), el('A', 'bpmn:UserTask'), el('B', 'bpmn:UserTask')],
        [flow('f0', 'S', 'G'), flow('fa', 'G', 'A', { condition: ' ' }), flow('fb', 'G', 'B', { condition: '\t' })],
        'c7',
      );
      const flows = Object.fromEntries(fillPlaceholders(gw).graph.flows.map((f) => [f.id, f]));
      expect(flows.fa.condition).toBe('${false}');
      expect(flows.fb).toMatchObject({ default: true });
      expect(flows.fb.condition).toBeUndefined();
    });
  });

  describe.each(['c7', 'c8'] as const)('%s roots that exist but are empty', (target) => {
    const withRoot = (type: RichGraphElement['type'], kind: 'message' | 'signal' | 'error' | 'escalation', list: 'messages' | 'signals' | 'errors' | 'escalations') => {
      const g = retarget(only('T', type, { name: 'Card Declined', eventDefinition: kind, ref: 'R1' }), target);
      g[list] = [{ id: 'R1', name: '' }];
      return g;
    };

    it.each([
      ['message', 'messages'],
      ['signal', 'signals'],
    ] as const)('a %s root without a name is named after the element that points to it', (kind, list) => {
      const base = withRoot('bpmn:IntermediateCatchEvent', kind, list);
      const filled = fillPlaceholders(base).graph;
      expect(filled[list]?.[0]).toMatchObject({ id: 'R1', name: 'Card Declined' });
      expect(kindsOf(filled, 'T')).toContain(kind);
      roundTrips(base);
    });

    it('keeps a name the root has', () => {
      const base = withRoot('bpmn:IntermediateCatchEvent', 'message', 'messages');
      base.messages = [{ id: 'R1', name: 'Mine' }];
      expect(fillPlaceholders(base).graph.messages?.[0]).toMatchObject({ id: 'R1', name: 'Mine' });
    });

    it('a throwing error event gets the code of its root', () => {
      const base = withRoot('bpmn:EndEvent', 'error', 'errors');
      const filled = fillPlaceholders(base).graph;
      expect(filled.errors?.[0]).toEqual({ id: 'R1', name: '', code: 'Card_Declined' });
      roundTrips(base);
    });

    it('an escalation throw event gets a code too', () => {
      const base = withRoot('bpmn:IntermediateThrowEvent', 'escalation', 'escalations');
      expect(fillPlaceholders(base).graph.escalations?.[0].code).toBe('Card_Declined');
      roundTrips(base);
    });

    it('a catching error event keeps a root without a code: it stays a catch-all', () => {
      const filled = fillPlaceholders(withRoot('bpmn:BoundaryEvent', 'error', 'errors'));
      expect(filled.graph.errors?.[0].code).toBeUndefined();
      expect(fillPlaceholders(filled.graph).changed).toBe(false);
    });

    it(
      target === 'c8'
        ? 'a catching escalation event gets a code too: Zeebe never catches an escalation without one'
        : 'a catching escalation event keeps a root without a code',
      () => {
        const filled = fillPlaceholders(withRoot('bpmn:BoundaryEvent', 'escalation', 'escalations'));
        expect(filled.graph.escalations?.[0].code).toBe(target === 'c8' ? 'Card_Declined' : undefined);
        expect(fillPlaceholders(filled.graph).changed).toBe(false);
        expect(stripPlaceholders(filled.graph).escalations?.[0].code).toBeUndefined();
      },
    );

    it('a code a user or the model changed is its own: not reported, not stripped', () => {
      const filled = fillPlaceholders(withRoot('bpmn:EndEvent', 'error', 'errors')).graph;
      const edited: RichGraph = { ...filled, errors: filled.errors?.map((r) => ({ ...r, code: 'E42' })) };
      expect(placeholderItems(edited)).toEqual([]);
      expect(stripPlaceholders(edited).errors?.[0].code).toBe('E42');
      expect(fillPlaceholders(edited).changed).toBe(false);
    });
  });

  it('c7: a boundary catch and a throwing end on one error root: the throw fills the code', () => {
    const base = graph(
      [
        el('S', 'bpmn:StartEvent'),
        el('Sub', 'bpmn:SubProcess'),
        el('Fail', 'bpmn:EndEvent', { name: 'Failed', eventDefinition: 'error', ref: 'Err', subprocessId: 'Sub' }),
        el('B', 'bpmn:BoundaryEvent', { name: 'Failed', eventDefinition: 'error', ref: 'Err', attachedTo: 'Sub' }),
        el('E', 'bpmn:EndEvent'),
      ],
      [flow('f1', 'S', 'Sub'), flow('f2', 'B', 'E')],
      'c7',
    );
    base.errors = [{ id: 'Err', name: '' }];
    expect(fillPlaceholders(base).graph.errors?.[0].code).toBe('Failed');
  });

  describe('review round 1', () => {
    const timerOf = (g: RichGraph) => elementOf(g, 'T').timer;
    const blankTimer = (type: 'duration' | 'cycle' | 'date', target: 'c7' | 'c8') =>
      retarget(only('T', 'bpmn:IntermediateCatchEvent', { eventDefinition: 'timer', timer: { type, value: ' ' } }), target);

    it.each([
      ['duration', 'PT1M'],
      ['cycle', 'R/PT1M'],
      ['date', '2099-01-01T00:00:00Z'],
    ] as const)('a blank %s timer keeps its type with a value of that type, and strip restores the type', (type, value) => {
      for (const target of ['c7', 'c8'] as const) {
        const base = blankTimer(type, target);
        const filled = fillPlaceholders(base).graph;
        expect(timerOf(filled)).toEqual({ type, value });
        expect(kindsOf(filled, 'T')).toEqual(['timer']);
        expect(fillPlaceholders(filled).changed).toBe(false);
        expect(timerOf(stripPlaceholders(filled))?.type).toBe(type);
        expect(isBlankValue(timerOf(stripPlaceholders(filled))?.value)).toBe(true);
      }
    });

    it('an absent timer is still a duration and strip removes it', () => {
      const base = retarget(only('T', 'bpmn:IntermediateCatchEvent', { eventDefinition: 'timer' }), 'c8');
      const filled = fillPlaceholders(base).graph;
      expect(timerOf(filled)).toEqual({ type: 'duration', value: 'PT1M' });
      expect(timerOf(stripPlaceholders(filled))).toBeUndefined();
    });

    it('strip decides what is live before it changes anything: filled twice, stripped clean', () => {
      const base = retarget(only('T', 'bpmn:IntermediateCatchEvent', { name: 'Reply', eventDefinition: 'message', ref: 'R1' }), 'c7');
      base.messages = [{ id: 'R1', name: '' }];
      const once = fillPlaceholders(base).graph;
      expect(once.messages?.[0].name).toBe('Reply');
      // The model drops the reference; the next fill finds the (now named) root again and adds its root token last.
      const dropped: RichGraph = {
        ...once,
        elements: once.elements.map((e) => {
          if (e.id !== 'T') return e;
          const { ref: _ref, ...rest } = e;
          void _ref;
          return rest;
        }),
      };
      const twice = fillPlaceholders(dropped).graph;
      expect(elementOf(twice, 'T').ref).toBe('R1');
      const stripped = stripPlaceholders(twice);
      expect(elementOf(stripped, 'T').ref).toBeUndefined();
      expect(stripped.messages).toEqual([{ id: 'R1', name: '' }]);
      expect(elementOf(stripped, 'T').ext).toBeUndefined();
    });

    it.each(['External', ' EXTERNAL '])('c7: camunda:type=%j without a topic is an external task too', (type) => {
      const base = only('T', 'bpmn:ServiceTask', { ext: { props: { 'camunda:type': type } } });
      expect(elementOf(fillPlaceholders(base).graph, 'T').ext?.props).toEqual({ 'camunda:type': type, 'camunda:topic': 'placeholder' });
    });

    it('c7: blank implementation attributes are not left beside the placeholder expression', () => {
      const base = only('T', 'bpmn:ServiceTask', { ext: { props: { 'camunda:type': ' ', 'camunda:class': '', 'camunda:retries': 'x' } } });
      expect(elementOf(fillPlaceholders(base).graph, 'T').ext?.props).toEqual({ 'camunda:retries': 'x', 'camunda:expression': '${true}' });
      const event = only('T', 'bpmn:IntermediateThrowEvent', {
        eventDefinition: 'message',
        ext: { nested: { 'eventDefinitions[0]': { props: { 'camunda:type': '' } } } },
      });
      expect(elementOf(fillPlaceholders(event).graph, 'T').ext?.nested?.['eventDefinitions[0]']?.props).toEqual({ 'camunda:expression': '${true}' });
    });

    it('c8: a multi-instance loop without an input collection gets one; a collection of the user stays', () => {
      const loopExt = (entry: Record<string, unknown>) => ({ ext: { nested: { loopCharacteristics: { extensions: [{ $type: 'zeebe:LoopCharacteristics', ...entry }] } } } }) as Partial<RichGraphElement>;
      const base = retarget(only('T', 'bpmn:ServiceTask', { loop: { type: 'parallel' }, ...loopExt({ inputElement: 'item' }) }), 'c8');
      const loopEntry = (g: RichGraph) => elementOf(g, 'T').ext?.nested?.loopCharacteristics?.extensions?.[0];
      const filled = fillPlaceholders(base).graph;
      expect(loopEntry(filled)).toEqual({ $type: 'zeebe:LoopCharacteristics', inputElement: 'item', inputCollection: '=[]' });
      expect(kindsOf(filled, 'T')).toContain('loop');
      expect(fillPlaceholders(filled).changed).toBe(false);
      expect(loopEntry(stripPlaceholders(filled))).toEqual({ $type: 'zeebe:LoopCharacteristics', inputElement: 'item' });
      const own = retarget(only('T', 'bpmn:ServiceTask', { loop: { type: 'sequential' }, ...loopExt({ inputCollection: '=items' }) }), 'c8');
      expect(loopEntry(fillPlaceholders(own).graph)).toEqual({ $type: 'zeebe:LoopCharacteristics', inputCollection: '=items' });
      expect(kindsOf(fillPlaceholders(own).graph, 'T')).not.toContain('loop');
      const standard = retarget(only('T', 'bpmn:ServiceTask', { loop: { type: 'standard' }, ...loopExt({}) }), 'c8');
      expect(loopEntry(fillPlaceholders(standard).graph)).toEqual({ $type: 'zeebe:LoopCharacteristics' });
    });

    it('c8: a multi-instance loop without the zeebe loop extension gets one, and strip takes it out again', () => {
      const base = retarget(only('T', 'bpmn:Task', { loop: { type: 'parallel' } }), 'c8');
      const loopEntry = (g: RichGraph) => elementOf(g, 'T').ext?.nested?.loopCharacteristics?.extensions?.[0];
      const filled = fillPlaceholders(base).graph;
      expect(loopEntry(filled)).toEqual({ $type: 'zeebe:LoopCharacteristics', inputCollection: '=[]' });
      expect(placeholderItems(filled).map((i) => [i.id, i.kinds])).toEqual([['T', ['loop']]]);
      expect(fillPlaceholders(filled).changed).toBe(false);
      expect(elementOf(stripPlaceholders(filled), 'T').ext).toBeUndefined();
      // An empty zeebe loop extension of the user comes back empty, not removed.
      const empty = retarget(
        only('T', 'bpmn:ServiceTask', {
          loop: { type: 'sequential' },
          ext: { nested: { loopCharacteristics: { extensions: [{ $type: 'zeebe:LoopCharacteristics' }] } } },
        }),
        'c8',
      );
      expect(loopEntry(stripPlaceholders(fillPlaceholders(empty).graph))).toEqual({ $type: 'zeebe:LoopCharacteristics' });
    });

    it('c7: a multi-instance loop without a collection or a cardinality gets a collection, and strip takes it out again', () => {
      const collection = (g: RichGraph) => elementOf(g, 'T').ext?.nested?.loopCharacteristics?.props?.['camunda:collection'];
      const base = only('T', 'bpmn:UserTask', { loop: { type: 'parallel' } });
      const filled = fillPlaceholders(base).graph;
      expect(collection(filled)).toBe(PLACEHOLDER.c7.collection);
      expect(placeholderItems(filled).map((i) => [i.id, i.kinds])).toEqual([['T', ['loop']]]);
      expect(fillPlaceholders(filled).changed).toBe(false);
      expect(elementOf(stripPlaceholders(filled), 'T').ext).toBeUndefined();
      const counted = only('T', 'bpmn:UserTask', { loop: { type: 'sequential', cardinality: '3' } });
      expect(collection(fillPlaceholders(counted).graph)).toBeUndefined();
      const own = only('T', 'bpmn:UserTask', {
        loop: { type: 'parallel' },
        ext: { nested: { loopCharacteristics: { props: { 'camunda:collection': '${items}' } } } },
      });
      expect(collection(fillPlaceholders(own).graph)).toBe('${items}');
      expect(collection(fillPlaceholders(only('T', 'bpmn:UserTask', { loop: { type: 'standard' } })).graph)).toBeUndefined();
    });

    it.each(['c7', 'c8'] as const)('%s: the filled loop lints clean and survives an export and an import', async (target) => {
      const filled = fillPlaceholders(retarget(only('T', 'bpmn:UserTask', { loop: { type: 'parallel' } }), target)).graph;
      const { xml } = await buildDiagramXml(filled);
      const result = await validateBpmn(xml);
      expect(result.lint.filter((l) => l.id === 'T')).toEqual([]);
      const { rootElement } = await createModdle(target).fromXML(xml);
      expect((await lintDefinitions(rootElement, target)).filter((i) => i.elementId === 'T')).toEqual([]);
      const { graph: imported } = await importBpmnXml(xml);
      expect(extMismatches(imported, filled).filter((o) => o !== 'engine data docAttrs')).toEqual([]);
      expect(placeholderItems(imported)).toEqual(placeholderItems(filled));
      expect(fillPlaceholders(imported).changed).toBe(false);
    });
  });

  describe('through an export and an import', () => {
    const cases = [
      ['c8', () => retarget(only('T', 'bpmn:ScriptTask', ext({ $type: 'zeebe:Script', resultVariable: 'v' })), 'c8')],
      ['c8', () => retarget(only('T', 'bpmn:ServiceTask', ext({ $type: 'zeebe:TaskDefinition', retries: '5' })), 'c8')],
      ['c7', () => only('T', 'bpmn:ServiceTask', { ext: { props: { 'camunda:type': 'external' } } })],
    ] as const;

    it.each(cases)('%s: fill, build, import: nothing differs and nothing is filled again', async (_t, make) => {
      const filled = fillPlaceholders(make()).graph;
      const { xml } = await buildDiagramXml(filled);
      const { graph: imported } = await importBpmnXml(xml);
      expect(extMismatches(imported, filled).filter((o) => o !== 'engine data docAttrs')).toEqual([]);
      expect(placeholderItems(imported)).toEqual(placeholderItems(filled));
      expect(fillPlaceholders(imported).changed).toBe(false);
    });
  });

  describe('upstream fixtures with an empty extension', () => {
    it.each([
      ['script-task', scriptTaskC8, 'ScriptTask_2'],
      ['business-rule-called-decision', calledDecisionC8, 'BusinessRuleTask_2'],
    ])('c8 %s: the empty extension is filled and lint no longer reports it', async (_name, xml, id) => {
      const { graph } = await importBpmnXml(xml);
      const filled = fillPlaceholders(graph).graph;
      expect(placeholderItems(filled).map((i) => i.id)).toContain(id);
      const built = await buildDiagramXml(filled);
      const result = await validateBpmn(built.xml);
      expect(result.lint.filter((l) => l.rule.includes('implementation') && l.id === id)).toEqual([]);
    });
  });
});

describe('timers imported from XML with an empty definition', () => {
  const wrap = (body: string, c8: boolean) => `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:zeebe="http://camunda.org/schema/zeebe/1.0" xmlns:modeler="http://camunda.org/schema/modeler/1.0" id="Defs" targetNamespace="http://bpmn.io/schema/bpmn" modeler:executionPlatform="${c8 ? 'Camunda Cloud' : 'Camunda Platform'}" modeler:executionPlatformVersion="${c8 ? '8.8.0' : '7.22.0'}">
  <bpmn:process id="P" isExecutable="true">${body}</bpmn:process>
</bpmn:definitions>`;
  const process = `
    <bpmn:startEvent id="S" name="Every"><bpmn:outgoing>f1</bpmn:outgoing><bpmn:timerEventDefinition><bpmn:timeCycle /></bpmn:timerEventDefinition></bpmn:startEvent>
    <bpmn:serviceTask id="T" name="Work"><bpmn:incoming>f1</bpmn:incoming><bpmn:outgoing>f2</bpmn:outgoing></bpmn:serviceTask>
    <bpmn:boundaryEvent id="B" name="Too late" attachedToRef="T"><bpmn:outgoing>f4</bpmn:outgoing><bpmn:timerEventDefinition><bpmn:timeDate /></bpmn:timerEventDefinition></bpmn:boundaryEvent>
    <bpmn:intermediateCatchEvent id="W" name="Wait"><bpmn:incoming>f2</bpmn:incoming><bpmn:outgoing>f3</bpmn:outgoing><bpmn:timerEventDefinition><bpmn:timeDuration /></bpmn:timerEventDefinition></bpmn:intermediateCatchEvent>
    <bpmn:endEvent id="E" name="Done"><bpmn:incoming>f3</bpmn:incoming></bpmn:endEvent>
    <bpmn:endEvent id="E2" name="Late"><bpmn:incoming>f4</bpmn:incoming></bpmn:endEvent>
    <bpmn:sequenceFlow id="f1" sourceRef="S" targetRef="T" />
    <bpmn:sequenceFlow id="f2" sourceRef="T" targetRef="W" />
    <bpmn:sequenceFlow id="f3" sourceRef="W" targetRef="E" />
    <bpmn:sequenceFlow id="f4" sourceRef="B" targetRef="E2" />`;
  const timers = (g: RichGraph) => Object.fromEntries(g.elements.filter((e) => e.timer).map((e) => [e.id, e.timer]));

  it('imports the type of each empty definition with a blank value', async () => {
    const { graph } = await importBpmnXml(wrap(process, true));
    expect(Object.fromEntries(Object.entries(timers(graph)).map(([id, t]) => [id, t?.type]))).toEqual({ S: 'cycle', B: 'date', W: 'duration' });
    for (const t of Object.values(timers(graph))) expect(t?.value.trim()).toBe('');
  });

  it('a definition with a value wins over an empty sibling, and none at all stays without a timer', async () => {
    const both = await importBpmnXml(
      wrap(`<bpmn:startEvent id="S" name="Every"><bpmn:timerEventDefinition><bpmn:timeDate /><bpmn:timeCycle>R3/PT1H</bpmn:timeCycle></bpmn:timerEventDefinition></bpmn:startEvent>`, true),
    );
    expect(both.graph.elements[0].timer).toEqual({ type: 'cycle', value: 'R3/PT1H' });
    const none = await importBpmnXml(wrap(`<bpmn:startEvent id="S" name="Every"><bpmn:timerEventDefinition /></bpmn:startEvent>`, true));
    expect(none.graph.elements[0]).toMatchObject({ eventDefinition: 'timer' });
    expect(none.graph.elements[0].timer).toBeUndefined();
  });

  it.each([true, false])('c8=%s: the filled timers keep their type, a start event never gets a duration, and it lints clean', async (c8) => {
    const { graph } = await importBpmnXml(wrap(process, c8));
    const filled = fillPlaceholders(graph).graph;
    expect(timers(filled)).toEqual({
      S: { type: 'cycle', value: 'R/PT1M' },
      B: { type: 'date', value: '2099-01-01T00:00:00Z' },
      W: { type: 'duration', value: 'PT1M' },
    });
    const built = await buildDiagramXml(filled);
    expect(built.xml).toContain('<bpmn:timeCycle>R/PT1M</bpmn:timeCycle>');
    expect(errorsOf(await validateBpmn(built.xml))).toEqual([]);
    // Round trip: nothing more to fill, and strip brings the types back with blank values.
    const { graph: again } = await importBpmnXml(built.xml);
    expect(fillPlaceholders(again).changed).toBe(false);
    expect(placeholderItems(again)).toEqual(placeholderItems(filled));
    const stripped = timers(stripPlaceholders(filled));
    expect(Object.fromEntries(Object.entries(stripped).map(([id, t]) => [id, t?.type]))).toEqual({ S: 'cycle', B: 'date', W: 'duration' });
  });

  it('a timer export and import without an engine keeps the type of an empty definition', async () => {
    const { graph } = await importBpmnXml(wrap(process, true));
    const plain = { ...graph, target: 'none' as const };
    const { xml } = await buildDiagramXml(plain);
    const { graph: again } = await importBpmnXml(xml);
    expect(Object.fromEntries(Object.entries(timers(again)).map(([id, t]) => [id, t?.type]))).toEqual({ S: 'cycle', B: 'date', W: 'duration' });
  });

  it('an absent timer on a start event becomes a cycle, on other events a duration', () => {
    const start = retarget(only('S2', 'bpmn:StartEvent', { eventDefinition: 'timer' }), 'c8');
    const filled = fillPlaceholders(start).graph;
    expect(elementOf(filled, 'S2').timer).toEqual({ type: 'cycle', value: 'R/PT1M' });
    expect(placeholderItems(filled).find((i) => i.id === 'S2')?.kinds).toEqual(['timer']);
    expect(elementOf(stripPlaceholders(filled), 'S2').timer).toBeUndefined();
  });
});

describe('the implementation of a Business Rule Task, for the decision link', () => {
  const brt = (target: ExecutionTarget, extra: Partial<RichGraphElement> = {}) => retarget(only('T', 'bpmn:BusinessRuleTask', extra), target);
  const tokensOn = (g: RichGraph) => JSON.stringify(elementOf(g, 'T').ext?.extensions ?? []);

  describe.each(['c7', 'c8'] as const)('%s', (target) => {
    it('the placeholder the app filled in is not an implementation of the user; releasing removes it and its marker', () => {
      const filled = fillPlaceholders(brt(target)).graph;
      expect(hasUserImplementation(elementOf(filled, 'T'), target)).toBe(false);
      const released = releaseImplementation(filled, 'T');
      expect(elementOf(released, 'T').ext).toBeUndefined();
      expect(placeholderItems(released)).toEqual([]);
    });

    it('a graph without anything to release comes back as it is', () => {
      const graph = brt(target);
      expect(releaseImplementation(graph, 'T')).toBe(graph);
      expect(releaseImplementation(graph, 'missing')).toBe(graph);
    });
  });

  it('c7: a class, delegate expression, expression, external topic or connector is the user\'s own', () => {
    const owned: Array<Record<string, string>> = [
      { 'camunda:class': 'com.acme.Do' },
      { 'camunda:delegateExpression': '${bean}' },
      { 'camunda:expression': '${mine}' },
      { 'camunda:type': 'external', 'camunda:topic': 'pay' },
    ];
    for (const props of owned) {
      expect(hasUserImplementation(elementOf(brt('c7', { ext: { props } }), 'T'), 'c7')).toBe(true);
    }
    const connector = brt('c7', { ext: { extensions: [{ $type: 'camunda:Connector', connectorId: 'http' }] } });
    expect(hasUserImplementation(elementOf(connector, 'T'), 'c7')).toBe(true);
  });

  it('c7: an expression the user wrote over the placeholder expression is the user\'s own, and keeps its marker value dead', () => {
    const filled = fillPlaceholders(brt('c7')).graph;
    const edited: RichGraph = {
      ...filled,
      elements: filled.elements.map((e) => (e.id === 'T' ? { ...e, ext: { ...e.ext, props: { 'camunda:expression': '${mine}' } } } : e)),
    };
    expect(hasUserImplementation(elementOf(edited, 'T'), 'c7')).toBe(true);
    expect(elementOf(releaseImplementation(edited, 'T'), 'T').ext?.props).toEqual({ 'camunda:expression': '${mine}' });
  });

  it('c7: a blank attribute is not an implementation and leaves; a user implementation leaves only on request', () => {
    const blank = brt('c7', { ext: { props: { 'camunda:type': ' ', 'camunda:resultVariable': 'r' } } });
    expect(hasUserImplementation(elementOf(blank, 'T'), 'c7')).toBe(false);
    expect(elementOf(releaseImplementation(blank, 'T'), 'T').ext?.props).toEqual({ 'camunda:resultVariable': 'r' });

    const own = brt('c7', { ext: { props: { 'camunda:class': 'com.acme.Do', 'camunda:decisionRef': 'dish' } } });
    expect(releaseImplementation(own, 'T')).toBe(own);
    expect(elementOf(releaseImplementation(own, 'T', true), 'T').ext?.props).toEqual({ 'camunda:decisionRef': 'dish' });
  });

  it('c7: a placeholder topic goes, the external type of the user is still theirs', () => {
    const base = brt('c7', { ext: { props: { 'camunda:type': 'external' } } });
    const filled = fillPlaceholders(base).graph;
    expect(elementOf(filled, 'T').ext?.props).toMatchObject({ 'camunda:topic': 'placeholder' });
    expect(hasUserImplementation(elementOf(filled, 'T'), 'c7')).toBe(true);
    const released = releaseImplementation(filled, 'T');
    expect(elementOf(released, 'T').ext?.props).toEqual({ 'camunda:type': 'external' });
  });

  it('c8: a job type of the user is the user\'s own; a blank task definition is not and goes', () => {
    const own = brt('c8', { ext: { extensions: [{ $type: 'zeebe:TaskDefinition', type: 'pay', retries: '3' }] } });
    expect(hasUserImplementation(elementOf(own, 'T'), 'c8')).toBe(true);
    expect(releaseImplementation(own, 'T')).toBe(own);
    expect(elementOf(releaseImplementation(own, 'T', true), 'T').ext).toBeUndefined();

    const blank = brt('c8', { ext: { extensions: [{ $type: 'zeebe:TaskDefinition', type: ' ' }] } });
    expect(hasUserImplementation(elementOf(blank, 'T'), 'c8')).toBe(false);
    expect(elementOf(releaseImplementation(blank, 'T'), 'T').ext).toBeUndefined();
  });

  it('c8: a placeholder called decision is not a link; releasing keeps the empty shell for the link to fill and the other tokens', () => {
    const empty = brt('c8', { ext: { extensions: [{ $type: 'zeebe:CalledDecision' }] } });
    const filled = fillPlaceholders(empty).graph;
    expect(hasPlaceholderDecisionId(elementOf(filled, 'T'))).toBe(true);
    const released = releaseImplementation(filled, 'T');
    expect(elementOf(released, 'T').ext?.extensions).toEqual([{ $type: 'zeebe:CalledDecision' }]);
    expect(tokensOn(released)).not.toContain(MARKER);
    expect(hasPlaceholderDecisionId(elementOf(released, 'T'))).toBe(false);
  });

  it('keeps tokens that are not about the implementation', () => {
    const marked = brt('c7', {
      ext: {
        props: { 'camunda:expression': PLACEHOLDER.c7.expression },
        extensions: [{ $type: 'camunda:Properties', values: [{ $type: 'camunda:Property', name: MARKER, value: 'implementation;timer' }] }],
      },
    });
    const released = releaseImplementation(marked, 'T');
    expect(elementOf(released, 'T').ext?.props).toBeUndefined();
    expect(tokensOn(released)).toContain('"value":"timer"');
    expect(tokensOn(released)).not.toContain('implementation');
  });
});

describe('c8 user task', () => {
  const task = (ext?: RichGraphElement['ext']) => retarget(only('U', 'bpmn:UserTask', { name: 'Approve', ext }), 'c8');
  const typesOf = (g: RichGraph) => (elementOf(g, 'U').ext?.extensions ?? []).map((e) => e.$type);
  const tokenText = (g: RichGraph) => JSON.stringify(elementOf(g, 'U').ext?.extensions ?? []);

  it('gets the Camunda user task and a form reference, marked', () => {
    const { graph: filled, changed } = fillPlaceholders(task());
    expect(changed).toBe(true);
    expect(elementOf(filled, 'U').ext?.extensions).toEqual(
      expect.arrayContaining([
        { $type: 'zeebe:UserTask' },
        { $type: 'zeebe:FormDefinition', externalReference: PLACEHOLDER.c8.formReference },
      ]),
    );
    expect(tokenText(filled)).toContain('userTask;userTask.form');
  });

  it('is not a placeholder to replace: not reported, and a second pass changes nothing', () => {
    const filled = fillPlaceholders(task()).graph;
    expect(placeholderItems(filled)).toEqual([]);
    const again = fillPlaceholders(filled);
    expect(again.changed).toBe(false);
    expect(again.graph).toBe(filled);
  });

  it('strip is the inverse of fill', () => {
    const base = task();
    expect(stripPlaceholders(fillPlaceholders(base).graph)).toEqual(base);
  });

  it('c7 and plain BPMN user tasks get no Camunda 8 data', () => {
    expect(typesOf(fillPlaceholders(only('U', 'bpmn:UserTask')).graph)).toEqual([]);
    expect(fillPlaceholders(retarget(only('U', 'bpmn:UserTask'), 'none')).changed).toBe(false);
  });

  it('keeps a job-worker user task and a form it cannot take', () => {
    const jobWorker = task({ extensions: [{ $type: 'zeebe:TaskDefinition', type: 'approve' }] });
    expect(typesOf(fillPlaceholders(jobWorker).graph)).toEqual(['zeebe:TaskDefinition']);
    const formKey = task({ extensions: [{ $type: 'zeebe:FormDefinition', formKey: 'camunda-forms:bpmn:f1' }] });
    expect(typesOf(fillPlaceholders(formKey).graph)).toEqual(['zeebe:FormDefinition']);
    const empty = task({ extensions: [{ $type: 'zeebe:FormDefinition' }] });
    expect(typesOf(fillPlaceholders(empty).graph)).toEqual(['zeebe:FormDefinition']);
  });

  it('adds only what is missing: the user task beside a linked form, the form beside a user task', () => {
    const linked = fillPlaceholders(task({ extensions: [{ $type: 'zeebe:FormDefinition', formId: 'review' }] })).graph;
    expect(elementOf(linked, 'U').ext?.extensions).toContainEqual({ $type: 'zeebe:FormDefinition', formId: 'review' });
    expect(tokenText(linked)).toContain('"value":"userTask"');
    expect(stripPlaceholders(linked)).toEqual(task({ extensions: [{ $type: 'zeebe:FormDefinition', formId: 'review' }] }));

    const bare = fillPlaceholders(task({ extensions: [{ $type: 'zeebe:UserTask' }] })).graph;
    expect(tokenText(bare)).toContain('"value":"userTask.form"');
    expect(stripPlaceholders(bare)).toEqual(task({ extensions: [{ $type: 'zeebe:UserTask' }] }));
  });

  it('a form reference the user replaced is theirs: not stripped, not filled again', () => {
    const filled = fillPlaceholders(task()).graph;
    const edited: RichGraph = {
      ...filled,
      elements: filled.elements.map((e) =>
        e.id === 'U'
          ? { ...e, ext: { ...e.ext, extensions: (e.ext?.extensions ?? []).map((x) => (x.$type === 'zeebe:FormDefinition' ? { ...x, externalReference: 'https://forms/approve' } : x)) } }
          : e,
      ),
    };
    const stripped = stripPlaceholders(edited);
    expect(elementOf(stripped, 'U').ext?.extensions).toEqual([{ $type: 'zeebe:FormDefinition', externalReference: 'https://forms/approve' }]);
    expect(fillPlaceholders(edited).changed).toBe(false);
  });

  it('lints clean on 8.6 with no warning, and survives an export and an import', async () => {
    const filled = fillPlaceholders(task()).graph;
    const { xml } = await buildDiagramXml(filled);
    const result = await validateBpmn(xml, { xsd: false });
    expect(result.target).toBe('c8');
    expect(result.lint.filter((l) => l.rule.startsWith('camunda-compat/'))).toEqual([]);

    const { graph: imported } = await importBpmnXml(xml);
    expect(typesOf(imported)).toEqual(typesOf(filled));
    expect(fillPlaceholders(imported).changed).toBe(false);
    expect(typesOf(stripPlaceholders(imported))).toEqual([]);
  });
});
