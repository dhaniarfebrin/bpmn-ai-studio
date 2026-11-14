// The store this test imports reads localStorage while it loads. The default jsdom environment provides one; the
// node environment depended on the runtime's own global, which is not usable in every run (NOTES.md, 2026-11-10).
import { afterEach, describe, expect, it } from 'vitest';
import { t } from '@/i18n';
import { useAppStore } from '@/store/useAppStore';
import { friendlyNormalizeWarning } from './friendlyMessages';
import { graphToXml } from './graphToXml';
import { normalizeRichGraph } from './richGraphNormalize';
import { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';

afterEach(() => useAppStore.setState({ locale: 'en' }));

const NOW = '2026-01-01T00:00:00.000Z';

// The "two pools" answer a model gives when it describes each party as a lane and forgets
// the poolId: same shape as the prod smoke run that exported no message flow.
function twoPartyGraph(over: Partial<RichGraph> = {}): RichGraph {
  return RichGraph.parse({
    version: 1,
    description: 'd',
    meta: { createdAt: NOW, updatedAt: NOW, originalPrompt: '', editHistory: [] },
    process: { id: 'Process_1', name: 'Order', kind: 'process' },
    pools: [
      { id: 'pool_customer', name: 'Customer' },
      { id: 'pool_shop', name: 'Shop' },
    ],
    lanes: [
      { id: 'lane_c', name: 'Customer', order: 0 },
      { id: 'lane_s', name: 'Shop', order: 1 },
    ],
    elements: [
      { id: 'c_start', type: 'bpmn:StartEvent', name: 'Start', laneId: 'lane_c' },
      { id: 'c_place', type: 'bpmn:Task', name: 'Place order', laneId: 'lane_c' },
      { id: 'c_recv', type: 'bpmn:Task', name: 'Receive goods', laneId: 'lane_c' },
      { id: 'c_end', type: 'bpmn:EndEvent', name: 'End', laneId: 'lane_c' },
      { id: 's_start', type: 'bpmn:StartEvent', name: 'Start', laneId: 'lane_s' },
      { id: 's_conf', type: 'bpmn:Task', name: 'Confirm order', laneId: 'lane_s' },
      { id: 's_ship', type: 'bpmn:Task', name: 'Ship goods', laneId: 'lane_s' },
      { id: 's_end', type: 'bpmn:EndEvent', name: 'End', laneId: 'lane_s' },
    ],
    flows: [
      { id: 'f1', from: 'c_start', to: 'c_place', kind: 'sequence' },
      { id: 'f2', from: 'c_place', to: 'c_recv', kind: 'sequence' },
      { id: 'f3', from: 'c_recv', to: 'c_end', kind: 'sequence' },
      { id: 'f4', from: 's_start', to: 's_conf', kind: 'sequence' },
      { id: 'f5', from: 's_conf', to: 's_ship', kind: 'sequence' },
      { id: 'f6', from: 's_ship', to: 's_end', kind: 'sequence' },
      { id: 'm1', from: 'c_place', to: 's_conf', kind: 'message' },
      { id: 'm2', from: 's_ship', to: 'c_recv', kind: 'message' },
    ],
    ...over,
  });
}

const messageFlows = (xml: string) => (xml.match(/<bpmn:messageFlow /g) ?? []).length;
const toXml = (g: RichGraph) => graphToXml(richGraphToRenderGraph(normalizeRichGraph(g).graph));

describe('lane without poolId joins the pool of the same name', () => {
  it('keeps the message flows and exports them (nopool repro)', () => {
    const { graph, warnings } = normalizeRichGraph(twoPartyGraph());
    expect(graph.lanes?.map((lane) => [lane.id, lane.poolId])).toEqual([
      ['lane_c', 'pool_customer'],
      ['lane_s', 'pool_shop'],
    ]);
    expect(graph.flows.filter((flow) => flow.kind === 'message').map((flow) => flow.id)).toEqual(['m1', 'm2']);
    expect(warnings.filter((w) => w.code === 'pool-by-name')).toHaveLength(2);
    expect(warnings.map((w) => w.code)).not.toContain('message-same-pool');
    expect(warnings.every((w) => !friendlyNormalizeWarning(w, graph).visible)).toBe(true);
    expect(messageFlows(toXml(twoPartyGraph()))).toBe(2);
  });

  it('matches after trim and case folding, and also repairs an unknown poolId', () => {
    const { graph } = normalizeRichGraph(
      twoPartyGraph({
        lanes: [
          { id: 'lane_c', name: '  customer ', order: 0, poolId: 'nope' },
          { id: 'lane_s', name: 'SHOP', order: 1 },
        ],
      }),
    );
    expect(graph.lanes?.map((lane) => lane.poolId)).toEqual(['pool_customer', 'pool_shop']);
  });

  it('is idempotent: a second pass has nothing left to repair', () => {
    const once = normalizeRichGraph(twoPartyGraph());
    const twice = normalizeRichGraph(once.graph);
    expect(twice.graph).toEqual(once.graph);
    expect(twice.warnings).toEqual([]);
  });

  it('ignores black boxes and ambiguous names, falling back to the first process pool', () => {
    const blackBox = normalizeRichGraph(
      twoPartyGraph({
        pools: [
          { id: 'pool_customer', name: 'Customer', blackBox: true },
          { id: 'pool_shop', name: 'Shop' },
        ],
        lanes: [{ id: 'lane_c', name: 'Customer', order: 0 }],
        elements: [],
        flows: [],
      }),
    );
    expect(blackBox.graph.lanes?.[0].poolId).toBe('pool_shop');
    const dup = normalizeRichGraph(
      twoPartyGraph({
        pools: [
          { id: 'pool_a', name: 'Team' },
          { id: 'pool_b', name: 'team' },
        ],
        lanes: [{ id: 'lane_t', name: 'Team', order: 0 }],
        elements: [],
        flows: [],
      }),
    );
    expect(dup.graph.lanes?.[0].poolId).toBe('pool_a');
  });
});

describe('fallback demotion is reported to the user', () => {
  // Lane names differ from the pool names, so the fallback is all that is left.
  const unmatched = () =>
    twoPartyGraph({
      lanes: [
        { id: 'lane_c', name: 'Buyer side', order: 0 },
        { id: 'lane_s', name: 'Seller side', order: 1 },
      ],
    });

  it('flags each demoted message flow and the emptied pool as visible', () => {
    const input = unmatched();
    const { graph, warnings } = normalizeRichGraph(input);
    expect(graph.flows.filter((flow) => flow.kind === 'message')).toEqual([]);
    expect(messageFlows(toXml(input))).toBe(0);
    const visible = warnings
      .map((warning) => ({ code: warning.code, ...friendlyNormalizeWarning(warning, input) }))
      .filter((entry) => entry.visible);
    expect(visible.map((entry) => entry.code)).toEqual([
      'pool-emptied',
      'message-demoted',
      'message-demoted',
    ]);
    expect(visible[0].text).toBe(t('friendly.poolEmptied', { name: 'Shop' }));
    expect(visible[1].text).toBe(t('friendly.messageDemoted'));
  });

  it('keeps a same-pool message flow the model wrote with explicit pools cosmetic', () => {
    const input = twoPartyGraph({
      lanes: [
        { id: 'lane_c', name: 'Customer', order: 0, poolId: 'pool_customer' },
        { id: 'lane_s', name: 'Shop', order: 1, poolId: 'pool_customer' },
      ],
    });
    const { warnings } = normalizeRichGraph(input);
    expect(warnings.map((w) => w.code)).not.toContain('message-demoted');
    expect(warnings.map((w) => w.code)).toContain('message-same-pool');
    expect(warnings.every((w) => !friendlyNormalizeWarning(w, input).visible)).toBe(true);
  });

  it('has an Indonesian text and names the pool, falling back to its id', () => {
    useAppStore.setState({ locale: 'id' });
    const warning = { code: 'pool-emptied', message: 'pool pool_shop: no lane was assigned to it' };
    expect(friendlyNormalizeWarning(warning, unmatched()).text).toBe(
      t('friendly.poolEmptied', { name: 'Shop' }),
    );
    expect(friendlyNormalizeWarning(warning, unmatched()).text).toMatch(/^Pool "Shop" kosong/);
    expect(friendlyNormalizeWarning(warning, null).text).toContain('"pool_shop"');
  });
});
