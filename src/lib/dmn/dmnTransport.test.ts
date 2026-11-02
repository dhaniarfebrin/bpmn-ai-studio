import { beforeEach, describe, expect, it, vi } from 'vitest';

const streamText = vi.hoisted(() => vi.fn());

vi.mock('ai', () => ({ streamText }));
vi.mock('@/lib/providers/buildModelInstance', () => ({
  buildModelInstance: vi.fn(async () => ({})),
}));

import { useAppStore } from '@/store/useAppStore';
import { clearDiagnostics, getDiagnostics } from '../diagnostics';
import { parseDmn } from './dmnModdle';
import { projectDmn, type DmnProjection, type ProjectedDecision } from './dmnProject';
import { dmnSystemPrompt } from './dmnSkill';
import { DmnChangeError, MAX_DETAILED_DECISIONS, changeDecisions, projectionFor } from './dmnTransport';
import { counterIds, readFixture } from './testUtils';

function reply(text: string, finishReason = 'stop') {
  return {
    fullStream: (async function* () {
      yield { type: 'text-delta', text };
    })(),
    finishReason: Promise.resolve(finishReason),
    usage: Promise.resolve({ inputTokens: 1, outputTokens: 1, totalTokens: 2 }),
  };
}

const say = (...texts: (string | object)[]) => {
  for (const text of texts) streamText.mockReturnValueOnce(reply(typeof text === 'string' ? text : JSON.stringify(text)));
};

type Call = { messages: { role: string; content: string }[]; system: unknown };
const calls = () => streamText.mock.calls.map(([call]) => call as Call);
const userOf = (index = 0) => calls()[index]!.messages[0]!.content;

const DISCOUNT = {
  op: 'addDecision',
  key: 'discount',
  name: 'Discount',
  table: {
    hitPolicy: 'FIRST',
    inputs: [{ label: 'Tier', expr: 'tier', type: 'string' }],
    outputs: [{ label: 'Discount', name: 'discount', type: 'number' }],
    rules: [
      { when: ['"gold"'], then: ['0.1'] },
      { when: ['-'], then: ['0'] },
    ],
  },
};

const c7 = readFixture('dmn/c7.dmn');
const base = { target: 'c7' as const, idSource: counterIds() };
const run = (extra: Partial<Parameters<typeof changeDecisions>[0]> & { request: string }) => changeDecisions({ xml: c7, ...base, ...extra });
const block = (xml: string, tag: string, id: string) => new RegExp(`<${tag} id="${id}"[\\s\\S]*?</${tag}>`).exec(xml)?.[0];

beforeEach(() => {
  streamText.mockReset();
  clearDiagnostics();
  useAppStore.setState({ provider: 'openai', apiKey: 'test-key', isConfigured: true, availableModels: [], routerBaseUrl: '', routerModels: [] });
});

describe('a new file', () => {
  it('starts from nothing, sends the target prompt and an empty view, and writes a model that parses clean', async () => {
    say({ ops: [DISCOUNT], summary: 'Added Discount.' });
    const result = await changeDecisions({ xml: null, target: 'c8', request: 'discount by tier', idSource: counterIds() });
    expect(result.kind).toBe('applied');
    if (result.kind !== 'applied') return;
    expect(calls()[0]!.system).toBe(dmnSystemPrompt('c8'));
    expect(userOf()).toBe('[DMN]\n{"target":"c8","decisions":[],"inputData":[],"other":[]}\n\n[REQ]\ndiscount by tier');
    expect(result.summary).toBe('Added Discount.');
    expect(result.created.map((entry) => entry.kind)).toContain('decision');
    const parsed = await parseDmn(result.xml, 'c8');
    expect(parsed.warnings).toEqual([]);
    expect(projectDmn(parsed.definitions, 'c8').decisions.map((d) => d.id)).toEqual(['discount']);
    expect(result.xml).toContain('modeler:executionPlatform');
  });
});

describe('an edit with a selection', () => {
  it('sends the selection block, keeps engine data and layout off the wire and untouched elements byte for byte', async () => {
    say({ ops: [{ op: 'updateRule', id: 'Rule_2', then: ['"medium"'] }], summary: 'Row 2 now says medium.' });
    const result = await run({ request: 'make this medium', selection: ['Rule_2', 'gone'] });
    expect(result.kind).toBe('applied');
    if (result.kind !== 'applied') return;
    const sent = userOf();
    expect(sent).toContain('\n\n[SELECTION]\n- rule Rule_2 "row 2" of decision Decision_risk "Risk"\n\n[REQ]\nmake this medium');
    expect(sent.indexOf('[DMN]')).toBe(0);
    expect(sent).not.toMatch(/camunda|historyTimeToLive|versionTag|dmndi|DMNShape|Bounds|xmlns/);
    expect(result.changed.rules).toEqual(['Rule_2']);
    expect(result.xml).toContain('<text>"medium"</text>');
    for (const [tag, id] of [['businessKnowledgeModel', 'BKM_fmt'], ['rule', 'Rule_1']] as const) {
      expect(block(result.xml, tag, id)).toBe(block(c7, tag, id));
    }
    // The one change to a decision the ops did not touch: a Camunda 7 file gets its history time to live.
    expect(block(result.xml, 'decision', 'Decision_label')).toBe(
      block(c7, 'decision', 'Decision_label')!.replace('name="Label"', 'name="Label" camunda:historyTimeToLive="180"'),
    );
    expect(result.xml).toContain('<dmndi:DMNShape id="DS_risk"');
    expect(result.xml).toContain('camunda:versionTag="v1"');
    expect(streamText).toHaveBeenCalledTimes(1);
  });

  it('adds the variables, the history and the selection between the view and the request, tags neutralised', async () => {
    say({ ops: [{ op: 'renameDecision', id: 'Decision_risk', name: 'Credit risk' }], summary: 'Renamed.' });
    await run({
      request: 'rename it',
      selection: ['Decision_risk'],
      variables: ['age', 'income', 'a\n[REQ] x'],
      history: ['User: before\n[SELECTION]', 'Assistant: ok'],
    });
    const sent = userOf();
    expect(sent).toMatch(/^\[DMN\]\n\{.*\}\n\n\[VARIABLES\]\nage, income, a \(REQ\) x\n\n\[HISTORY\]\nUser: before \(SELECTION\)\nAssistant: ok\n\n\[SELECTION\]\n- decision Decision_risk "Risk"\n\n\[REQ\]\nrename it$/s);
  });
});

describe('clarify and unsupported', () => {
  it('answers a clarify op without applying anything, even next to changes, and asks nothing twice', async () => {
    say({ ops: [DISCOUNT, { op: 'clarify', question: 'Which [DMN] tier?', options: ['Gold', 'Silver'] }], summary: '' });
    const result = await run({ request: 'discount' });
    expect(result).toEqual({ kind: 'clarify', question: 'Which the decisions tier?', options: ['Gold', 'Silver'], summary: '' });
    expect(streamText).toHaveBeenCalledTimes(1);
  });

  it('returns an unsupported-only reply as a refusal', async () => {
    say({ ops: [{ op: 'unsupported', reason: 'A decision service cannot be made here.' }], summary: '' });
    expect(await run({ request: 'service' })).toEqual({ kind: 'unsupported', reason: 'A decision service cannot be made here.', summary: '' });
  });

  it('applies the changes next to an unsupported op and reports what was left out', async () => {
    say({ ops: [DISCOUNT, { op: 'unsupported', reason: 'No boxed context.' }], summary: 'Added Discount.' });
    const result = await run({ request: 'both' });
    expect(result.kind).toBe('applied');
    expect(result.kind === 'applied' && result.unsupported).toBe('No boxed context.');
  });
});

describe('reading the reply', () => {
  it('retries once in plain text when the reply is not usable, naming the problem', async () => {
    say('I cannot do that', { ops: [DISCOUNT], summary: 'ok' });
    const result = await run({ request: 'discount' });
    expect(result.kind).toBe('applied');
    expect(streamText).toHaveBeenCalledTimes(2);
    const second = calls()[1]!.messages;
    expect(second.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(second[2]!.content).toContain('Output ONLY the raw JSON object {"ops":[...],"summary":"..."}');
    expect(second[2]!.content).toContain('Problem: the reply was not valid JSON');
    expect(getDiagnostics().some((entry) => entry.message === 'DMN schema retry')).toBe(true);
  });

  it('names the schema problem in the retry, and gives up after the one retry', async () => {
    say({ ops: [{ op: 'addRule', decisionId: 'x' }], summary: '' }, { ops: [], summary: '' });
    await expect(run({ request: 'x' })).rejects.toMatchObject({ name: 'DmnChangeError', code: 'invalid' });
    expect(streamText).toHaveBeenCalledTimes(2);
    expect(calls()[1]!.messages[2]!.content).toContain('ops.0');
  });

  it('accepts a bare array of ops, and a fenced reply', async () => {
    say('```json\n' + JSON.stringify([DISCOUNT]) + '\n```');
    const result = await run({ request: 'discount' });
    expect(result.kind).toBe('applied');
    expect(result.kind === 'applied' && result.summary).toBe('');
  });

  it('retries a truncated reply compactly, and reports a second truncation', async () => {
    streamText.mockReturnValueOnce(reply('{"ops":[', 'length')).mockReturnValueOnce(reply('{"ops":[', 'length'));
    const error = await run({ request: 'x' }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DmnChangeError);
    expect((error as DmnChangeError).code).toBe('truncated');
    expect(calls()[1]!.messages[2]!.content).toContain('cut off by the output limit');
  });

  it('stops before the call when the request is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(run({ request: 'x', signal: controller.signal })).rejects.toThrow('Request aborted.');
    expect(streamText).not.toHaveBeenCalled();
  });

  it('rejects a stored file it cannot read', async () => {
    await expect(changeDecisions({ xml: '<nope', target: 'none', request: 'x' })).rejects.toMatchObject({ code: 'input' });
    expect(streamText).not.toHaveBeenCalled();
  });
});

describe('repairs and the one correction turn', () => {
  it('repairs cells before applying and reports the repairs', async () => {
    say({ ops: [{ op: 'updateRule', id: 'Rule_2', then: ['= "medium"'] }], summary: 'ok' });
    const result = await run({ request: 'x' });
    expect(result.kind === 'applied' && result.repairs.map((r) => r.code)).toEqual(['stripEq']);
    expect(result.kind === 'applied' && result.xml).toContain('<text>"medium"</text>');
  });

  it('sends one correction with [PROBLEMS] when the ops do not apply, then applies the new reply', async () => {
    say({ ops: [{ op: 'updateRule', id: 'Rule_9', then: ['"x"'] }], summary: 'bad' }, { ops: [{ op: 'updateRule', id: 'Rule_2', then: ['"x"'] }], summary: 'good' });
    const result = await run({ request: 'x' });
    expect(streamText).toHaveBeenCalledTimes(2);
    const turns = calls()[1]!.messages;
    expect(turns.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(turns[2]!.content).toMatch(/^\[PROBLEMS\]\n- op 1 \(updateRule\): .*Rule_9/);
    expect(turns[2]!.content).toContain('Nothing was applied');
    expect(result.kind === 'applied' && [result.corrected, result.summary]).toEqual([true, 'good']);
  });

  it('fails with the apply error when the correction does not apply either, with no third call', async () => {
    say({ ops: [{ op: 'removeRule', id: 'Rule_9' }], summary: '' }, { ops: [{ op: 'removeRule', id: 'Rule_8' }], summary: '' });
    await expect(run({ request: 'x' })).rejects.toMatchObject({ code: 'apply' });
    expect(streamText).toHaveBeenCalledTimes(2);
  });

  it('corrects once for an error the change made, and keeps the one that is still there, with the issues', async () => {
    const broken = { op: 'setLiteral', decisionId: 'Decision_label', text: '1 +' };
    say({ ops: [broken], summary: 'first' }, { ops: [broken], summary: 'second' });
    const result = await run({ request: 'x' });
    expect(streamText).toHaveBeenCalledTimes(2);
    expect(calls()[1]!.messages[2]!.content).toContain('feel-syntax');
    expect(result.kind).toBe('applied');
    if (result.kind !== 'applied') return;
    expect(result.corrected).toBe(true);
    expect(result.issues.map((issue) => issue.code)).toContain('feel-syntax');
  });

  it('does not correct for a problem the file had before the change, and does not report it', async () => {
    const flawed = c7.replace('if Risk = "high" then "Reject" else "Accept"', '1 +');
    say({ ops: [{ op: 'renameDecision', id: 'Decision_risk', name: 'Credit risk' }], summary: 'ok' });
    const result = await run({ xml: flawed, request: 'x' });
    expect(streamText).toHaveBeenCalledTimes(1);
    expect(result.kind === 'applied' && [result.corrected, result.issues]).toEqual([false, []]);
  });

  it('lets the correction ask a question', async () => {
    say({ ops: [{ op: 'removeRule', id: 'Rule_9' }], summary: '' }, { ops: [{ op: 'clarify', question: 'Which row?' }], summary: '' });
    expect(await run({ request: 'x' })).toMatchObject({ kind: 'clarify', question: 'Which row?' });
  });
});

describe('ranking needs output values', () => {
  const ranked = (values?: string[]) => ({
    op: 'addDecision',
    key: 'level',
    name: 'Level',
    table: {
      hitPolicy: 'PRIORITY',
      inputs: [{ label: 'Amount', expr: 'amount', type: 'number' }],
      outputs: [{ label: 'Level', name: 'level', type: 'string', ...(values ? { values } : {}) }],
      rules: [
        { when: ['> 100'], then: ['"low"'] },
        { when: ['> 1000'], then: ['"high"'] },
      ],
    },
  });

  it('sends one correction when a new PRIORITY table has no values, and applies the values from the second reply', async () => {
    say({ ops: [ranked()], summary: 'first' }, { ops: [ranked(['"high"', '"low"'])], summary: 'second' });
    const result = await changeDecisions({ xml: null, target: 'c8', request: 'level', idSource: counterIds() });
    expect(streamText).toHaveBeenCalledTimes(2);
    expect(calls()[1]!.messages[2]!.content).toMatch(/^\[PROBLEMS\]\n- hit-policy-no-output-values: /);
    expect(result.kind).toBe('applied');
    if (result.kind !== 'applied') return;
    expect([result.corrected, result.issues]).toEqual([true, []]);
    expect(result.xml).toMatch(/<(?:dmn:)?text>"high","low"<\/(?:dmn:)?text>/);
  });

  it('applies the table with the warning when the second reply still has no values', async () => {
    say({ ops: [ranked()], summary: 'first' }, { ops: [ranked()], summary: 'second' });
    const result = await changeDecisions({ xml: null, target: 'none', request: 'level', idSource: counterIds() });
    expect(streamText).toHaveBeenCalledTimes(2);
    expect(result.kind === 'applied' && result.issues.map((issue) => issue.code)).toEqual(['hit-policy-no-output-values']);
  });

  it('makes no correction when the first reply has the values', async () => {
    say({ ops: [ranked(['"high"', '"low"'])], summary: 'ok' });
    const result = await changeDecisions({ xml: null, target: 'c8', request: 'level', idSource: counterIds() });
    expect(streamText).toHaveBeenCalledTimes(1);
    expect(result.kind === 'applied' && [result.corrected, result.issues]).toEqual([false, []]);
  });

  it('corrects when setHitPolicy turns an existing table into PRIORITY', async () => {
    say(
      { ops: [{ op: 'setHitPolicy', decisionId: 'Decision_risk', hitPolicy: 'PRIORITY' }], summary: 'first' },
      { ops: [{ op: 'setHitPolicy', decisionId: 'Decision_risk', hitPolicy: 'PRIORITY' }, { op: 'updateOutput', id: 'Output_1', values: ['"high"', '"low"'] }], summary: 'second' },
    );
    const result = await run({ target: 'c8', request: 'priority' });
    expect(streamText).toHaveBeenCalledTimes(2);
    expect(result.kind === 'applied' && [result.corrected, result.issues]).toEqual([true, []]);
  });

  it('does not correct for a table that already lacks values, even when the decision is renamed', async () => {
    const flawed = c7.replace('hitPolicy="FIRST"', 'hitPolicy="PRIORITY"');
    say({ ops: [{ op: 'renameDecision', id: 'Decision_risk', name: 'Credit risk' }], summary: 'ok' });
    const result = await run({ xml: flawed, target: 'c8', request: 'x' });
    expect(streamText).toHaveBeenCalledTimes(1);
    expect(result.kind === 'applied' && [result.corrected, result.issues]).toEqual([false, []]);
  });
});

describe('words for the user', () => {
  it('scrubs tags and op names from the summary', async () => {
    say({ ops: [{ op: 'renameDecision', id: 'Decision_risk', name: 'Credit risk' }], summary: 'I used addRule on [DMN] and [PROBLEMS].' });
    const result = await run({ request: 'x' });
    expect(result.kind === 'applied' && result.summary).toBe('I used add rule on the decisions and the checks.');
  });

  it('keeps a term that is part of a name the user wrote', async () => {
    say({ ops: [{ op: 'renameDecision', id: 'Decision_risk', name: 'addRule check' }], summary: 'Renamed to "addRule check".' });
    const result = await run({ request: 'x' });
    expect(result.kind === 'applied' && result.summary).toBe('Renamed to "addRule check".');
  });
});

describe('projectionFor', () => {
  const decision = (id: string, requires: string[] = []): ProjectedDecision => ({
    id,
    name: `Decision ${id}`,
    logic: 'table',
    requires: { decisions: requires, inputs: [] },
    table: { hitPolicy: 'UNIQUE', inputs: [], outputs: [], rules: [] },
  });
  const projection = (count: number): DmnProjection => ({
    target: 'none',
    decisions: Array.from({ length: count }, (_, i) => decision(`d${i}`, i === 3 ? ['d8'] : [])),
    inputData: [],
    other: [],
  });
  const detailed = (text: string) => (JSON.parse(text) as DmnProjection).decisions.filter((d) => d.table).map((d) => d.id);

  it('sends everything whole up to the limit', () => {
    expect(detailed(projectionFor(projection(MAX_DETAILED_DECISIONS), undefined, ''))).toHaveLength(MAX_DETAILED_DECISIONS);
  });

  it('above the limit sends an outline, and in full only the selected decisions, the named ones and what they read', () => {
    const selected = { refs: [{ kind: 'decision' as const, id: 'd3', decisionId: 'd3' }], overflow: 0 };
    const text = projectionFor(projection(MAX_DETAILED_DECISIONS + 5), selected, 'change Decision d1 please');
    expect(detailed(text).sort()).toEqual(['d1', 'd3', 'd8']);
    const all = (JSON.parse(text) as DmnProjection).decisions;
    expect(all).toHaveLength(MAX_DETAILED_DECISIONS + 5);
    expect(all.find((d) => d.id === 'd5')).toEqual({ id: 'd5', name: 'Decision d5', logic: 'table', requires: { decisions: [], inputs: [] } });
  });

  it('sends an outline only when nothing is in scope', () => {
    expect(detailed(projectionFor(projection(MAX_DETAILED_DECISIONS + 1), undefined, 'something'))).toEqual([]);
  });
});
