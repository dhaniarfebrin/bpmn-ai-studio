import { describe, expect, it } from 'vitest';
import { buildDiagramXml } from '@/features/bpmn/canvasSync';
import { errorsOf, validateBpmn } from '../../scripts/validate-bpmn.mjs';
import { importBpmnXml } from './bpmnImport';
import type { ExecutionTarget } from './bpmnModdle';
import { fillPlaceholders, MARKER, PLACEHOLDER, placeholderItems, stripPlaceholders } from './enginePlaceholders';
import { withTarget } from './engineTarget';
import { extMismatches } from './extDigest';
import type { RichGraph, RichGraphElement, RichGraphFlow } from './richGraphSchema';

const now = '2026-01-01T00:00:00.000Z';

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
    const clean = await validateBpmn(filled.xml, { xsd: filled.laidOut });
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
