import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { describe, expect, it, vi } from 'vitest';
import type { RichGraph } from '@/lib/richGraphSchema';

vi.mock('@/features/bpmn/canvasSync', () => ({ readXml: vi.fn(async () => '<live/>') }));
vi.mock('@/lib/bpmnImport', () => ({ importBpmnXml: vi.fn() }));

import { importBpmnXml } from '@/lib/bpmnImport';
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
