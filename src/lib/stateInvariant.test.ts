/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decorate } from './bpmnDecorate';
import { importBpmnXml } from './bpmnImport';
import { graphToXml } from './graphToXml';
import { normalizeRichGraph } from './richGraphNormalize';
import type { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';
import { checkAppliedState } from './stateInvariant';

const render = (g: RichGraph) => graphToXml(richGraphToRenderGraph(normalizeRichGraph(g).graph));

function twoPools(): RichGraph {
  return {
    version: 1,
    description: 'Order process',
    meta: {
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      originalPrompt: '',
      editHistory: [],
    },
    process: { id: 'process_1', name: 'Order', kind: 'collaboration' },
    pools: [
      { id: 'Pool_1', name: 'Company' },
      { id: 'Pool_2', name: 'Client' },
    ],
    lanes: [{ id: 'Lane_1', name: 'Sales', order: 0, poolId: 'Pool_1' }],
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Start', laneId: 'Lane_1' },
      { id: 'task', type: 'bpmn:UserTask', name: 'Check order', laneId: 'Lane_1' },
      { id: 'end', type: 'bpmn:EndEvent', name: 'End', laneId: 'Lane_1' },
    ],
    flows: [
      { id: 'flow_1', from: 'start', to: 'task', kind: 'sequence' },
      { id: 'flow_2', from: 'task', to: 'end', kind: 'sequence' },
    ],
  };
}

describe('checkAppliedState', () => {
  it('reports nothing when canvas, stored and applied agree', async () => {
    const g = twoPools();
    expect(await checkAppliedState({ liveXml: render(g), stored: g, applied: twoPools() })).toEqual([]);
  });

  it('ignores meta and descriptions between stored and applied', async () => {
    const stored = { ...twoPools(), description: 'Renamed', meta: { ...twoPools().meta, updatedAt: 'later' } };
    expect(await checkAppliedState({ liveXml: null, stored, applied: twoPools() })).toEqual([]);
  });

  it('names the element that differs between stored and applied', async () => {
    const stored = twoPools();
    const applied = {
      ...twoPools(),
      elements: stored.elements.map((e) => (e.id === 'task' ? { ...e, name: 'Approve order' } : e)),
    };
    const mismatches = await checkAppliedState({ liveXml: null, stored, applied });
    expect(mismatches).toHaveLength(1);
    expect(mismatches[0]).toContain('task');
  });

  it('reports a pool the canvas is missing', async () => {
    const stored = twoPools();
    const onePool = { ...twoPools(), pools: [stored.pools![0]] };
    const mismatches = await checkAppliedState({ liveXml: render(onePool), stored, applied: stored });
    expect(mismatches.some((m) => m.includes('Client'))).toBe(true);
  });

  it('reports an element the canvas is missing', async () => {
    const stored = twoPools();
    const live = {
      ...twoPools(),
      elements: stored.elements.filter((e) => e.id !== 'task'),
      flows: [{ id: 'flow_1', from: 'start', to: 'end', kind: 'sequence' as const }],
    };
    const mismatches = await checkAppliedState({ liveXml: render(live), stored, applied: stored });
    expect(mismatches.some((m) => m.includes('task'))).toBe(true);
  });

  // Graphs the renderer cannot round-trip exactly: the canvas matches what the
  // stored graph renders to, so this is a renderer limit, not a divergence.
  it.each([
    [
      'two pools, no lanes, lane-less elements',
      (): RichGraph => ({
        ...twoPools(),
        lanes: [],
        elements: twoPools().elements.map((e) => ({ ...e, laneId: undefined })),
      }),
    ],
    [
      'one pool, no lanes, lane-less elements',
      (): RichGraph => ({
        ...twoPools(),
        pools: [{ id: 'Pool_1', name: 'Co' }],
        lanes: [],
        elements: twoPools().elements.map((e) => ({ ...e, laneId: undefined })),
      }),
    ],
  ])('reports nothing for %s rendered as is', async (_label, make) => {
    const g = make();
    expect(await checkAppliedState({ liveXml: render(g), stored: g, applied: g })).toEqual([]);
  });

  it('has no false positives on any fixture round trip', async () => {
    const files = ['src/lib/fixtures', 'e2e/fixtures'].flatMap((dir) =>
      readdirSync(dir)
        .filter((name) => name.endsWith('.bpmn'))
        .map((name) => join(dir, name)),
    );
    for (const file of files) {
      const { graph: g } = await importBpmnXml(readFileSync(file, 'utf8'), file);
      // The same two steps the app takes: render, then write the engine data the renderer leaves out.
      const { xml: liveXml } = await decorate(render(g), normalizeRichGraph(g).graph);
      expect({ file, mismatches: await checkAppliedState({ liveXml, stored: g, applied: g }) }).toEqual({
        file,
        mismatches: [],
      });
    }
  });
});
