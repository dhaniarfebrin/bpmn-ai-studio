import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { describe, expect, it, vi } from 'vitest';
import type { RichGraph } from '@/lib/richGraphSchema';

vi.mock('@/features/bpmn/canvasSync', () => ({ readXml: vi.fn(async () => '<live/>') }));
vi.mock('@/lib/bpmnImport', () => ({ importBpmnXml: vi.fn() }));

import { importBpmnXml } from '@/lib/bpmnImport';
import { buildFormContext, contextHash } from '@/lib/forms/formContext';
import { reconcileCanvas } from './reconcileCanvas';
import type { AppliedCanvas } from './types';

function graph(reviewName: string, laneName = 'Sales'): RichGraph {
  return {
    version: 1,
    description: 'Order process.',
    meta: { createdAt: '', updatedAt: '', originalPrompt: '', editHistory: [] },
    process: { id: 'process_1', name: 'Order', kind: 'process' },
    lanes: [{ id: 'lane_sales', name: laneName, order: 0 }],
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Start', laneId: 'lane_sales' },
      { id: 'review', type: 'bpmn:UserTask', name: reviewName, laneId: 'lane_sales' },
    ],
    flows: [{ id: 'f1', from: 'start', to: 'review', kind: 'sequence' }],
  };
}

function appliedCanvas(current: RichGraph): AppliedCanvas {
  return {
    graph: () => current,
    xml: () => '<applied/>',
    commitApplied: () => {},
    commitGraph: () => {},
    commitXml: () => {},
  };
}

const ctx = { modeler: {} as BpmnModeler };

describe('reconcileCanvas name locks', () => {
  it('locks ids the user renamed on the canvas', async () => {
    vi.mocked(importBpmnXml).mockResolvedValue({ graph: graph('Inspect', 'Front desk'), skipped: [] } as never);
    const stored = graph('Review');

    const base = await reconcileCanvas(ctx, stored, { applied: appliedCanvas(stored) });

    expect(base?.elements.find((element) => element.id === 'review')?.name).toBe('Inspect');
    expect(base?.meta.lockedNames).toEqual(['review', 'lane_sales']);
  });

  it('locks a pool the user renamed on the canvas, matched by its kept id', async () => {
    const withPool = (name: string): RichGraph => ({
      ...graph('Review'),
      pools: [{ id: 'pool_shop', name }],
      lanes: [{ id: 'lane_sales', name: 'Sales', order: 0, poolId: 'pool_shop' }],
    });
    vi.mocked(importBpmnXml).mockResolvedValue({ graph: withPool('Webshop'), skipped: [] } as never);
    const stored = withPool('Shop');

    const base = await reconcileCanvas(ctx, stored, { applied: appliedCanvas(stored) });

    expect(base?.pools?.[0]).toMatchObject({ id: 'pool_shop', name: 'Webshop' });
    expect(base?.meta.lockedNames).toEqual(['pool_shop']);
  });

  it('keeps earlier locks and adds none when names match', async () => {
    vi.mocked(importBpmnXml).mockResolvedValue({ graph: graph('Review'), skipped: [] } as never);
    const stored = graph('Review');
    const applied = { ...stored, meta: { ...stored.meta, lockedNames: ['start'] } };

    const base = await reconcileCanvas(ctx, stored, { applied: appliedCanvas(applied) });

    expect(base?.meta.lockedNames).toEqual(['start']);
  });

  it('adds no lock field when nothing was renamed', async () => {
    vi.mocked(importBpmnXml).mockResolvedValue({ graph: graph('Review'), skipped: [] } as never);
    const stored = graph('Review');

    const base = await reconcileCanvas(ctx, stored, { applied: appliedCanvas(stored) });

    expect(base?.meta).toEqual(stored.meta);
  });
});

// The model-only hints of the stored graph (BPMN XML cannot carry them), and the same graph as
// the importer returns it after a hand move: hints gone, one position changed.
function hinted(): RichGraph {
  const g = graph('Review');
  g.pools = [{ id: 'pool_shop', name: 'Shop', role: 'Seller' }];
  g.lanes = [
    {
      id: 'lane_sales',
      name: 'Sales',
      order: 0,
      poolId: 'pool_shop',
      role: 'Clerk',
      responsibilities: ['Check orders'],
    },
  ];
  g.elements[1] = {
    ...g.elements[1],
    attributes: { assignee: 'Dewi', inputs: ['Order'], outputs: ['Decision'], duration: 'PT1H' },
  };
  return g;
}

function imported(): RichGraph {
  const g = hinted();
  g.pools = [{ id: 'pool_shop', name: 'Shop' }];
  g.lanes = [{ id: 'lane_sales', name: 'Sales', order: 0, poolId: 'pool_shop' }];
  g.elements[1] = { id: 'review', type: 'bpmn:UserTask', name: 'Review', laneId: 'lane_sales' };
  return g;
}

describe('reconcileCanvas model-only hints', () => {
  it('keeps the context hash of a task across a hand move', async () => {
    vi.mocked(importBpmnXml).mockResolvedValue({ graph: imported(), skipped: [] } as never);
    const stored = hinted();

    const base = await reconcileCanvas(ctx, stored, { applied: appliedCanvas(stored) });

    expect(contextHash(buildFormContext(base!), 'review')).toBe(
      contextHash(buildFormContext(stored), 'review'),
    );
  });

  it('carries element, lane and pool hints by id', async () => {
    vi.mocked(importBpmnXml).mockResolvedValue({ graph: imported(), skipped: [] } as never);
    const stored = hinted();

    const base = await reconcileCanvas(ctx, stored, { applied: appliedCanvas(stored) });

    expect(base?.elements[1].attributes).toEqual(stored.elements[1].attributes);
    expect(base?.lanes?.[0].role).toBe('Clerk');
    expect(base?.lanes?.[0].responsibilities).toEqual(['Check orders']);
    expect(base?.pools?.[0].role).toBe('Seller');
  });

  it('keeps the live condition and a hint the live item already has', async () => {
    const live = imported();
    live.elements[1] = { ...live.elements[1], attributes: { condition: 'x > 1', assignee: 'Budi' } };
    vi.mocked(importBpmnXml).mockResolvedValue({ graph: live, skipped: [] } as never);
    const stored = hinted();
    stored.elements[1].attributes = { ...stored.elements[1].attributes, condition: 'old' };

    const base = await reconcileCanvas(ctx, stored, { applied: appliedCanvas(stored) });

    expect(base?.elements[1].attributes).toEqual({
      assignee: 'Budi',
      inputs: ['Order'],
      outputs: ['Decision'],
      duration: 'PT1H',
      condition: 'x > 1',
    });
  });

  it('drops no hint for an item the canvas lost and adds none for a new one', async () => {
    const live = imported();
    live.elements.push({ id: 'fresh', type: 'bpmn:UserTask', name: 'Fresh', laneId: 'lane_sales' });
    vi.mocked(importBpmnXml).mockResolvedValue({ graph: live, skipped: [] } as never);
    const stored = hinted();

    const base = await reconcileCanvas(ctx, stored, { applied: appliedCanvas(stored) });

    expect(base?.elements.find((e) => e.id === 'fresh')?.attributes).toBeUndefined();
  });
});
