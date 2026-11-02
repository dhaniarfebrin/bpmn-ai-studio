import { describe, expect, it } from 'vitest';
import { getTemplate } from '@/features/chat/templates';
import { fillPlaceholders } from '../../enginePlaceholders';
import type { RichGraph, RichGraphElement, RichGraphFlow } from '../../richGraphSchema';
import { emptyRegistry } from '../ids';
import { deriveGraphSections, lowerFirst } from './graph';
import { GRAPH_TEXT } from './graph.text';

const el = (id: string, type: RichGraphElement['type'], name: string, extra: Partial<RichGraphElement> = {}): RichGraphElement => ({
  id,
  type,
  name,
  ...extra,
});
const flow = (from: string, to: string, extra: Partial<RichGraphFlow> = {}): RichGraphFlow => ({
  id: `f_${from}_${to}`,
  from,
  to,
  kind: 'sequence',
  ...extra,
});
function graph(extra: Partial<RichGraph> & Pick<RichGraph, 'elements' | 'flows'>): RichGraph {
  return {
    version: 1,
    description: '',
    meta: { createdAt: '', updatedAt: '', originalPrompt: '', editHistory: [] },
    process: { id: 'p', name: 'Process', kind: 'process' },
    ...extra,
  };
}
const texts = (items: { text: string }[]) => items.map((i) => i.text);

describe('lowerFirst', () => {
  it('lowers a plain first word, keeps acronyms and drops the final period', () => {
    expect(lowerFirst('Fill in leave form')).toBe('fill in leave form');
    expect(lowerFirst('HR approves leave.')).toBe('HR approves leave');
    expect(lowerFirst('  Send   SMS ')).toBe('send SMS');
    expect(lowerFirst('')).toBe('');
  });
});

describe('graph text tables', () => {
  const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  it('have the same keys and {placeholders} in both languages, none empty', () => {
    expect(Object.keys(GRAPH_TEXT.id).sort()).toEqual(Object.keys(GRAPH_TEXT.en).sort());
    for (const key of Object.keys(GRAPH_TEXT.en) as (keyof typeof GRAPH_TEXT.en)[]) {
      expect(GRAPH_TEXT.id[key].trim(), key).not.toBe('');
      expect(placeholders(GRAPH_TEXT.id[key]), key).toEqual(placeholders(GRAPH_TEXT.en[key]));
    }
  });
});

describe('leave request template', () => {
  const g = getTemplate('leave-request', 'en');
  const out = deriveGraphSections(g, 'en');

  it('lists the lanes as actors', () => {
    expect(texts(out.users)).toEqual(['Employee', 'Manager', 'HR']);
    expect(out.users.every((i) => i.origin === 'derived' && i.status === 'ok')).toBe(true);
  });

  it('lists every step in flow order with its lane and type', () => {
    expect(out.flow[0].text).toBe('Employee: Need time off (start event)');
    expect(out.flow[1].text).toBe('Employee: Fill in leave form (user task)');
    expect(out.flow).toHaveLength(13);
    expect(out.steps.map((s) => s.id).slice(0, 3)).toEqual(['start', 't_form', 't_review']);
    expect(out.steps[1]).toMatchObject({ type: 'bpmn:UserTask', lane: 'Employee', pool: 'Leave request' });
  });

  it('writes one story per user task with stable US ids', () => {
    expect(out.stories.map((i) => [i.reqId, i.text])).toEqual([
      ['US-01', 'As Employee, I can fill in leave form.'],
      ['US-02', 'As Manager, I can review request.'],
      ['US-03', 'As HR, I can approve long leave.'],
    ]);
    expect(out.stories[0].refs).toEqual(['t_form']);
  });

  it('writes functional requirements by step type, gateways as routing', () => {
    const fr = Object.fromEntries(out.functional.map((i) => [i.refs[0], i]));
    expect(fr.t_form.text).toBe('The system shall let Employee fill in leave form.');
    expect(fr.g_ok.text).toBe('The system shall route the request by "Approved by manager?".');
    expect(fr.t_deduct.text).toMatch(/^The system shall automatically /);
    expect(fr.t_reject_mgr.text).toBe('The system shall send a message in the step "Notify employee: rejected".');
    expect(fr.start).toBeUndefined();
    expect(out.functional.map((i) => i.reqId)).toEqual(out.functional.map((_, n) => `FR-${String(n + 1).padStart(2, '0')}`));
  });

  it('marks a service task and send tasks without a system as to confirm', () => {
    const service = out.integrations.find((i) => i.refs[0] === 't_deduct')!;
    expect(service.status).toBe('confirm');
    expect(service.text).toContain('to confirm');
    expect(out.integrations.filter((i) => i.refs[0].startsWith('t_') && i.text.includes('sends a message'))).toHaveLength(3);
    expect(out.integrations.every((i) => i.reqId?.startsWith('INT-'))).toBe(true);
  });

  it('asks for deadlines and error handling the diagram does not model', () => {
    const evt = out.events.filter((i) => i.reqId?.startsWith('EVT-'));
    const exc = out.events.filter((i) => i.reqId?.startsWith('EXC-'));
    expect(evt).toHaveLength(1);
    expect(evt[0]).toMatchObject({ status: 'confirm' });
    expect(evt[0].text).toContain('SLA');
    expect(exc).toHaveLength(1);
    expect(exc[0].status).toBe('confirm');
  });

  it('says no engine is chosen for a plain diagram', () => {
    expect(out.engine).toHaveLength(1);
    expect(out.engine[0].text).toContain('plain BPMN');
  });

  it('writes the same structure in Indonesian with no unfilled pattern', () => {
    const id = deriveGraphSections(g, 'id');
    expect(id.stories[0].text).toBe('Sebagai Employee, saya dapat fill in leave form.');
    expect(id.functional[0].text).toMatch(/^Sistem harus /);
    for (const items of [id.users, id.flow, id.stories, id.functional, id.integrations, id.events, id.engine])
      for (const item of items) expect(item.text, item.text).not.toMatch(/\{\w+\}/);
    expect(id.events[0].text).toContain('SLA');
  });
});

describe('stable ids', () => {
  const base = [
    el('s', 'bpmn:StartEvent', 'Start'),
    el('a', 'bpmn:UserTask', 'Do A', { laneId: 'l' }),
    el('b', 'bpmn:UserTask', 'Do B', { laneId: 'l' }),
    el('e', 'bpmn:EndEvent', 'End'),
  ];
  const lanes = [{ id: 'l', name: 'Clerk', order: 0 }];

  it('keeps old numbers when a step appears or goes away and never reuses one', () => {
    const first = deriveGraphSections(graph({ lanes, elements: base, flows: [flow('s', 'a'), flow('a', 'b'), flow('b', 'e')] }), 'en');
    expect(first.stories.map((i) => i.reqId)).toEqual(['US-01', 'US-02']);

    // A new step in the middle gets the next free number, A and B keep theirs.
    const withNew = [...base.slice(0, 2), el('n', 'bpmn:UserTask', 'New', { laneId: 'l' }), ...base.slice(2)];
    const second = deriveGraphSections(
      graph({ lanes, elements: withNew, flows: [flow('s', 'a'), flow('a', 'n'), flow('n', 'b'), flow('b', 'e')] }),
      'en',
      first.registry,
    );
    expect(second.stories.map((i) => [i.refs[0], i.reqId])).toEqual([
      ['a', 'US-01'],
      ['n', 'US-03'],
      ['b', 'US-02'],
    ]);

    // B goes away, a later step does not take its number.
    const third = deriveGraphSections(
      graph({ lanes, elements: [base[0], base[1], el('z', 'bpmn:UserTask', 'Z', { laneId: 'l' }), base[3]], flows: [flow('s', 'a'), flow('a', 'z'), flow('z', 'e')] }),
      'en',
      second.registry,
    );
    expect(third.stories.map((i) => [i.refs[0], i.reqId])).toEqual([
      ['a', 'US-01'],
      ['z', 'US-04'],
    ]);
    expect(emptyRegistry().issued).toEqual({});
  });
});

describe('actors', () => {
  it('names a black-box pool as an external party to confirm, and a bare pool as a participant', () => {
    const out = deriveGraphSections(
      graph({
        pools: [
          { id: 'p1', name: 'Shop' },
          { id: 'p2', name: 'Bank', blackBox: true },
        ],
        elements: [el('s', 'bpmn:StartEvent', 'Start')],
        flows: [],
      }),
      'en',
    );
    expect(out.users[0].text).toBe('Shop (participant)');
    expect(out.users[1]).toMatchObject({ status: 'confirm' });
    expect(out.users[1].text).toContain('external party');
  });

  it('adds role, responsibilities, pool and parent lane, and assignees no lane stands for', () => {
    const out = deriveGraphSections(
      graph({
        pools: [
          { id: 'p1', name: 'A' },
          { id: 'p2', name: 'B' },
        ],
        lanes: [
          { id: 'l1', name: 'Boss', order: 0, poolId: 'p1', role: 'Approver', responsibilities: ['signs', 'audits'] },
          { id: 'l2', name: 'Deputy', order: 1, poolId: 'p1', parentLaneId: 'l1' },
        ],
        elements: [
          el('t1', 'bpmn:UserTask', 'Check', { laneId: 'l1', attributes: { assignee: 'Pat' } }),
          el('t2', 'bpmn:UserTask', 'Sign', { laneId: 'l1', attributes: { assignee: 'pat' } }),
          el('t3', 'bpmn:UserTask', 'Ask', { laneId: 'l2', attributes: { assignee: 'Boss' } }),
        ],
        flows: [],
      }),
      'en',
    );
    expect(out.users[0].text).toBe('Boss (in A) — Role: Approver. Responsibilities: signs; audits.');
    expect(out.users[1].text).toBe('Deputy (in A) (part of Boss)');
    expect(out.users[2].text).toBe('B (participant)');
    expect(out.users[3].text).toBe('Pat: named as assignee of "Check", "Sign".');
    expect(out.users).toHaveLength(4);
  });

  it('asks for the actors on a diagram without lanes or pools, and survives an empty graph', () => {
    const empty = deriveGraphSections(graph({ elements: [], flows: [] }), 'en');
    expect(empty.users).toHaveLength(1);
    expect(empty.users[0].status).toBe('confirm');
    expect(empty.flow).toEqual([]);
    expect(empty.events).toEqual([]);
    expect(empty.engine).toHaveLength(1);
  });
});

describe('steps and requirements', () => {
  it('uses a lane-less story with a role to confirm, the generic task as to confirm, and skips a manual task', () => {
    const out = deriveGraphSections(
      graph({
        elements: [
          el('u', 'bpmn:UserTask', 'Enter data'),
          el('m', 'bpmn:ManualTask', 'Sign paper'),
          el('g', 'bpmn:Task', 'Do something'),
          el('r', 'bpmn:BusinessRuleTask', 'Score'),
          el('c', 'bpmn:CallActivity', 'Run sub'),
          el('sp', 'bpmn:SubProcess', 'Inner'),
          el('rc', 'bpmn:ReceiveTask', 'Wait'),
        ],
        flows: [],
      }),
      'en',
    );
    expect(out.stories[0]).toMatchObject({ status: 'confirm', text: 'As a user (role to confirm), I can enter data.' });
    expect(out.functional.map((i) => i.refs[0])).toEqual(['u', 'g', 'r', 'c', 'sp', 'rc']);
    expect(out.functional[0].status).toBe('confirm');
    expect(out.functional[1].status).toBe('confirm');
    expect(out.functional[3].text).toBe('The system shall start the called process in the step "Run sub".');
  });

  it('adds the loop kind and the step description', () => {
    const out = deriveGraphSections(
      graph({
        elements: [el('t', 'bpmn:ServiceTask', 'Check item', { description: 'Looks   it up.', loop: { type: 'sequential' } })],
        flows: [],
      }),
      'en',
    );
    expect(out.flow[0].text).toBe('Check item (service task) — Looks it up (repeated one item at a time).');
    expect(out.functional[0].text).toBe('The system shall automatically check item (repeated one item at a time).');
  });

  it('lists a gateway as routing only when it splits', () => {
    const out = deriveGraphSections(
      graph({
        elements: [el('g', 'bpmn:ExclusiveGateway', 'Join?'), el('a', 'bpmn:UserTask', 'A'), el('p', 'bpmn:ParallelGateway', 'Fork')],
        flows: [flow('a', 'g'), flow('g', 'p'), flow('p', 'a')],
      }),
      'en',
    );
    expect(out.functional.map((i) => i.refs[0])).toEqual(['a']);
  });
});

describe('integrations', () => {
  it('uses the named system, the called process, message events and message flows with a pool endpoint', () => {
    const out = deriveGraphSections(
      graph({
        pools: [
          { id: 'pool_a', name: 'Company' },
          { id: 'pool_b', name: 'Bank', blackBox: true },
        ],
        lanes: [{ id: 'l', name: 'Clerk', order: 0, poolId: 'pool_a' }],
        messages: [{ id: 'm1', name: 'Payment order' }],
        elements: [
          el('s', 'bpmn:ServiceTask', 'Post invoice', { laneId: 'l', attributes: { system: 'ERP' } }),
          el('ca', 'bpmn:CallActivity', 'Credit check', { calledElement: 'credit_check' }),
          el('rv', 'bpmn:IntermediateCatchEvent', 'Payment arrives', { eventDefinition: 'message', ref: 'm1' }),
          el('mg', 'bpmn:IntermediateCatchEvent', 'Unnamed ref', { eventDefinition: 'message' }),
        ],
        flows: [flow('s', 'pool_b', { kind: 'message', ref: 'm1' }), flow('pool_b', 'rv', { kind: 'message' })],
      }),
      'en',
    );
    const by = (id: string) => out.integrations.find((i) => i.refs[0] === id)!;
    expect(by('s').text).toBe('The automatic step "Post invoice" uses the system ERP.');
    expect(by('s').status).toBe('ok');
    expect(by('ca').text).toBe('The step "Credit check" starts the called process credit_check.');
    expect(by('rv').text).toBe('The message event "Payment arrives" receives the message "Payment order".');
    expect(by('mg').status).toBe('confirm');
    expect(by('pool_b' as string)).toBeDefined();
    const flows = out.integrations.filter((i) => i.refs.length === 2);
    expect(flows[0].text).toBe('"Post invoice" (Company) sends the message "Payment order" to Bank.');
    expect(flows[1].text).toBe('Bank sends a message (its content is to confirm) to "Payment arrives".');
    expect(flows[1].status).toBe('confirm');
  });
});

describe('events and exceptions', () => {
  const doc = graph({
    elements: [
      el('t', 'bpmn:UserTask', 'Approve', { attributes: { duration: '2 days' } }),
      el('bt', 'bpmn:BoundaryEvent', 'Too slow', { eventDefinition: 'timer', timer: { type: 'duration', value: 'P2D' }, attachedTo: 't', cancelActivity: false }),
      el('be', 'bpmn:BoundaryEvent', 'Payment failed', { eventDefinition: 'error', ref: 'e1', attachedTo: 't' }),
      el('esc', 'bpmn:EndEvent', 'Escalate', { eventDefinition: 'escalation', ref: 'x1' }),
      el('wait', 'bpmn:IntermediateCatchEvent', 'Wait a day', { eventDefinition: 'timer', timer: { type: 'duration', value: 'PT24H' } }),
      el('rem', 'bpmn:UserTask', 'Remind'),
    ],
    errors: [{ id: 'e1', name: 'Payment error', code: 'ERR_PAY' }],
    escalations: [{ id: 'x1', name: 'Manager escalation', code: 'ESC_1' }],
    flows: [flow('bt', 'rem')],
  });
  const out = deriveGraphSections(doc, 'en');
  const byRef = (id: string) => out.events.find((i) => i.refs[0] === id)!;

  it('writes timers and step durations as EVT and has no SLA question when one exists', () => {
    expect(byRef('wait')).toMatchObject({ reqId: expect.stringMatching(/^EVT-/), text: 'The timer event "Wait a day" waits PT24H.', status: 'ok' });
    expect(out.events.find((i) => i.text.includes('expected to take'))!.text).toBe('The step "Approve" is expected to take 2 days.');
    expect(out.events.some((i) => i.text.includes('SLA'))).toBe(false);
  });

  it('writes boundary events and error or escalation events as EXC', () => {
    expect(byRef('bt')).toMatchObject({
      reqId: expect.stringMatching(/^EXC-/),
      text: 'The timer event "Too slow" on the step "Approve" does not interrupt the step. Time: P2D. Next step: "Remind".',
      status: 'ok',
      refs: ['bt', 't'],
    });
    expect(byRef('be').text).toBe(
      'The error event "Payment failed" on the step "Approve" interrupts the step. Code: ERR_PAY. No next step is modelled: what happens next is to confirm.',
    );
    expect(byRef('be').status).toBe('confirm');
    expect(byRef('esc').text).toBe('The step "Escalate" raises the escalation "Manager escalation".');
    expect(out.events.some((i) => i.text.startsWith('No error handling'))).toBe(false);
  });

  it('shows a placeholder timer as to confirm, not as the value the app filled in', () => {
    const c7 = deriveGraphSections(
      fillPlaceholders({ ...graph({ elements: [el('tm', 'bpmn:IntermediateCatchEvent', 'Later', { eventDefinition: 'timer' })], flows: [] }), target: 'c7' }).graph,
      'en',
    );
    const timer = c7.events.find((i) => i.refs[0] === 'tm')!;
    expect(timer.status).toBe('confirm');
    expect(timer.text).toBe('The timer event "Later": the time is to confirm.');
    expect(JSON.stringify(c7.events)).not.toContain('PT1M');
  });
});

describe('engine notes', () => {
  const secrets = ['com.secret.PayDelegate', '${secretExpr}', 'secret-topic', 'secretJob', 'https://hook.example', 'secretVar'];

  it('shows kinds and refs for Camunda 7 and never a class, expression, topic or mapping', () => {
    const g = graph({
      target: 'c7',
      elements: [
        el('a', 'bpmn:ServiceTask', 'Pay', { ext: { props: { 'camunda:class': secrets[0] } } }),
        el('b', 'bpmn:ServiceTask', 'Calc', { ext: { props: { 'camunda:expression': secrets[1] } } }),
        el('c', 'bpmn:ServiceTask', 'Queue', { ext: { props: { 'camunda:type': 'external', 'camunda:topic': secrets[2] } } }),
        el('d', 'bpmn:BusinessRuleTask', 'Decide', { ext: { props: { 'camunda:decisionRef': 'leave_approval', 'camunda:resultVariable': secrets[5] } } }),
        el('e', 'bpmn:ServiceTask', 'Nothing yet'),
        el('f', 'bpmn:CallActivity', 'Sub', { calledElement: 'sub_process' }),
      ],
      flows: [],
    });
    const out = deriveGraphSections(g, 'en');
    expect(texts(out.engine)).toEqual([
      'Execution engine: Camunda 7.',
      'The step "Pay": Java class.',
      'The step "Calc": expression.',
      'The step "Queue": external task worker.',
      'The step "Decide": decision table (leave_approval).',
      'The step "Nothing yet": no implementation is set, to confirm.',
      'The step "Sub": called process (sub_process).',
    ]);
    expect(out.engine[5].status).toBe('confirm');
    const all = JSON.stringify(out);
    for (const secret of secrets) expect(all).not.toContain(secret);
  });

  it('shows a job worker for Camunda 8 without the job type', () => {
    const g = graph({
      target: 'c8',
      elements: [
        el('a', 'bpmn:ServiceTask', 'Pay', { ext: { extensions: [{ $type: 'zeebe:TaskDefinition', type: secrets[3] }] } }),
        el('d', 'bpmn:BusinessRuleTask', 'Decide', { ext: { extensions: [{ $type: 'zeebe:CalledDecision', decisionId: 'risk_check', resultVariable: secrets[5] }] } }),
        el('s', 'bpmn:ScriptTask', 'Script', { ext: { extensions: [{ $type: 'zeebe:Script', expression: '=secretExpr', resultVariable: secrets[5] }] } }),
      ],
      flows: [],
    });
    const out = deriveGraphSections(g, 'en');
    expect(texts(out.engine)).toEqual([
      'Execution engine: Camunda 8.',
      'The step "Pay": job worker.',
      'The step "Decide": decision table (risk_check).',
      'The step "Script": script.',
    ]);
    const all = JSON.stringify(out);
    for (const secret of secrets) expect(all).not.toContain(secret);
    expect(all).not.toContain('secretExpr');
  });

  it('reports what the app filled in as a placeholder to confirm, without its value', () => {
    const bare = graph({
      target: 'c7',
      elements: [el('a', 'bpmn:ServiceTask', 'Pay'), el('r', 'bpmn:ReceiveTask', 'Wait for reply')],
      flows: [],
    });
    const filled = fillPlaceholders(bare).graph;
    const out = deriveGraphSections(filled, 'en');
    const pay = out.engine.filter((i) => i.refs[0] === 'a');
    expect(pay).toHaveLength(1);
    expect(pay[0]).toMatchObject({ status: 'confirm', text: 'The step "Pay": the implementation is a placeholder the app filled in, to confirm.' });
    expect(out.engine.find((i) => i.refs[0] === 'r')!.text).toContain('the message');
    const all = JSON.stringify(out.engine);
    expect(all).not.toContain('${true}');
    expect(all).not.toContain('placeholder"'); // no raw topic or expression value
  });
});
