import { beforeEach, describe, expect, it, vi } from 'vitest';

const streamText = vi.hoisted(() => vi.fn());

vi.mock('ai', () => ({ streamText }));
const recordDiagnostic = vi.hoisted(() => vi.fn());

vi.mock('./diagnostics', () => ({ recordDiagnostic }));
vi.mock('@/lib/providers/buildModelInstance', () => ({
  buildModelInstance: vi.fn(async () => ({})),
}));

import {
  analyzeRichGraph,
  determineIntent,
  editRichGraph,
  explainRichGraph,
  proposeGraphOps,
  repairRichGraph,
} from './llmTransport';
import { RichGraph } from './richGraphSchema';
import { useAppStore } from '@/store/useAppStore';

const now = '2026-01-01T00:00:00.000Z';
const MARK = 'ENGINE-ONLY-MARKER';
const ext = { attrs: { 'x:note': MARK }, raw: `<foo:n xmlns:foo="urn:foo">${MARK}</foo:n>` };

// Engine data in every slot a graph has.
const base = RichGraph.parse({
  version: 1,
  description: 'Order',
  meta: { createdAt: now, updatedAt: now, originalPrompt: 'x', editHistory: [] },
  process: { id: 'P', name: 'P', kind: 'collaboration' },
  collaborationExt: ext,
  pools: [{ id: 'Pool_A', name: 'Shop', processId: `Process_${MARK}`, ext, processExt: ext }],
  lanes: [{ id: 'L1', name: 'Clerk', order: 0, poolId: 'Pool_A', ext }],
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'Start', laneId: 'L1', ext },
    { id: 'E', type: 'bpmn:EndEvent', name: 'End', laneId: 'L1' },
  ],
  flows: [{ id: 'F', from: 'S', to: 'E', ext }],
  definitions: { raw: [`<foo:root xmlns:foo="urn:foo" a="${MARK}"/>`] },
  docAttrs: { namespaces: { x: 'urn:x' }, attrs: { exporter: MARK } },
  target: 'c7',
});

function result(text: string) {
  return {
    fullStream: (async function* () {
      yield { type: 'text-delta', text };
    })(),
    finishReason: Promise.resolve('stop'),
    usage: Promise.resolve({ completionTokens: 1, totalTokens: 1 }),
  };
}

const sent = () => JSON.stringify(streamText.mock.calls.map(([call]) => call.messages));

// A model reply: the graph as it was shown (no engine data), with one step added, and engine data it made up.
const reply = (extra: object = {}) =>
  JSON.stringify({
    version: 1,
    description: 'Order',
    meta: { createdAt: '', updatedAt: '', originalPrompt: '', editHistory: [] },
    process: { id: 'P', name: 'P', kind: 'collaboration' },
    pools: [{ id: 'Pool_A', name: 'Shop' }],
    lanes: [{ id: 'L1', name: 'Clerk', order: 0, poolId: 'Pool_A' }],
    elements: [
      { id: 'S', type: 'bpmn:StartEvent', name: 'Start', laneId: 'L1', ext: { attrs: { 'x:made': 'up' } } },
      { id: 'T', type: 'bpmn:Task', name: 'New', laneId: 'L1', ext: { attrs: { 'x:made': 'up' } } },
      { id: 'E', type: 'bpmn:EndEvent', name: 'End', laneId: 'L1' },
    ],
    flows: [
      { id: 'F', from: 'S', to: 'T' },
      { id: 'F2', from: 'T', to: 'E' },
    ],
    target: 'c8',
    docAttrs: { attrs: { exporter: 'made up' } },
    ...extra,
  });

beforeEach(() => {
  streamText.mockReset();
  recordDiagnostic.mockReset();
  useAppStore.setState({
    provider: 'openai',
    apiKey: 'test-key',
    isConfigured: true,
    availableModels: [],
    routerBaseUrl: '',
    routerModels: [],
    richGraph: null,
    bpmnImportWarnings: [],
  });
});

describe('the model never sees engine data (G1)', () => {
  const assertClean = () => {
    expect(streamText).toHaveBeenCalled();
    const text = sent();
    expect(text).toContain('Start');
    expect(text).not.toContain(MARK);
    expect(text).not.toMatch(/\\"(ext|processExt|processId|collaborationExt|definitions|docAttrs|target)\\"/);
  };

  it('edit', async () => {
    streamText.mockResolvedValue(result(reply()));
    await editRichGraph(base, 'add a step');
    assertClean();
  });

  it('intent', async () => {
    streamText.mockResolvedValue(result('{"intent":"talk"}'));
    await determineIntent('what is this?', base);
    assertClean();
  });

  it('explain', async () => {
    streamText.mockResolvedValue(result('An order.'));
    await explainRichGraph(base, 'what is this?');
    assertClean();
  });

  it('ops', async () => {
    streamText.mockResolvedValue(result('{"ops":[{"kind":"update-element","id":"S","patch":{"name":"Begin"}}]}'));
    await proposeGraphOps(base, 'rename');
    assertClean();
  });

  it('repair', async () => {
    streamText.mockResolvedValue(result(reply()));
    await repairRichGraph(base, ['T has no incoming flow'], 'add a step');
    assertClean();
  });
});

describe('engine data in a model reply is dropped and the base data comes back (T2, T3)', () => {
  it('an edit keeps the base ext, target, definitions and docAttrs, and gives the new step none', async () => {
    streamText.mockResolvedValue(result(reply()));
    const edited = await editRichGraph(base, 'add a step');
    expect(edited.elements.map((element) => element.id)).toEqual(['S', 'T', 'E']);
    expect(edited.elements.find((element) => element.id === 'S')?.ext).toEqual(ext);
    expect(edited.elements.find((element) => element.id === 'T')?.ext).toBeUndefined();
    expect(edited.flows.find((flow) => flow.id === 'F')?.ext).toEqual(ext);
    expect(edited.pools?.[0]).toMatchObject({ ext, processExt: ext, processId: `Process_${MARK}` });
    expect(edited.lanes?.[0].ext).toEqual(ext);
    expect(edited.collaborationExt).toEqual(ext);
    expect(edited.target).toBe('c7');
    expect(edited.definitions).toEqual(base.definitions);
    expect(edited.docAttrs).toEqual(base.docAttrs);
    expect(JSON.stringify(edited)).not.toContain('made up');
  });

  it('a reply that omits everything engine-related loses nothing', async () => {
    streamText.mockResolvedValue(result(reply({ target: undefined, docAttrs: undefined })));
    const edited = await editRichGraph(base, 'add a step');
    expect(edited.target).toBe('c7');
    expect(edited.docAttrs).toEqual(base.docAttrs);
  });

  it('a repair keeps the data of the graph it repaired', async () => {
    streamText.mockResolvedValue(result(reply()));
    const repaired = await repairRichGraph(base, ['x'], 'add a step');
    expect(repaired.elements.find((element) => element.id === 'S')?.ext).toEqual(ext);
    expect(repaired.collaborationExt).toEqual(ext);
  });

  it('a first draft carries no engine data at all', async () => {
    streamText.mockResolvedValue(result(reply()));
    const draft = await analyzeRichGraph('an order process');
    expect(JSON.stringify(draft)).not.toMatch(/"(ext|processExt|processId|collaborationExt|definitions|docAttrs|target)"/);
  });

  it('an ops reply cannot write engine data', async () => {
    streamText.mockResolvedValue(
      result(JSON.stringify({ ops: [{ kind: 'update-element', id: 'S', patch: { name: 'Begin', ext: { attrs: { 'x:made': 'up' } } } }] })),
    );
    const plan = await proposeGraphOps(base, 'rename');
    expect(JSON.stringify(plan)).not.toContain('made');
    expect(JSON.stringify(plan)).toContain('Begin');
  });
});
