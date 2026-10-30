import { describe, expect, it, vi } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { applyGraphOps } from '@/lib/applyGraphOps';
import { FALLBACK } from '@/lib/applyVerify';
import { decorate } from '@/lib/bpmnDecorate';
import { importBpmnXml } from '@/lib/bpmnImport';
import { graphToXml } from '@/lib/graphToXml';
import { normalizeRichGraph } from '@/lib/richGraphNormalize';
import { richGraphToRenderGraph } from '@/lib/richGraphToRender';
import assignment from '@/lib/fixtures/camunda/c8/assignment-definition.bpmn?raw';
import { replayOps } from './replayOps';

vi.mock('@/lib/applyGraphOps', () => ({ applyGraphOps: vi.fn() }));

// The incremental path: ops are replayed on the live canvas, then the canvas is read back and
// compared with the graph it should show. Engine data that differs sends the edit to the full render.
async function setup(liveXml: (written: string) => string) {
  const { graph } = await importBpmnXml(assignment);
  const normalized = normalizeRichGraph(graph).graph;
  const written = (await decorate(graphToXml(richGraphToRenderGraph(normalized)), normalized)).xml;
  let current = '<before/>';
  const modeler = {
    saveXML: vi.fn(async () => ({ xml: current })),
    importXML: vi.fn(async (xml: string) => {
      current = xml;
    }),
  };
  vi.mocked(applyGraphOps).mockImplementation(async () => {
    current = liveXml(written);
    return true;
  });
  const run = () => replayOps(modeler as unknown as BpmnModeler, graph, graph, [], written, '<before/>');
  return { run, modeler };
}

describe('replayOps and engine data', () => {
  it('accepts a canvas that holds the engine data of the graph', async () => {
    const { run, modeler } = await setup((written) => written);
    expect(await run()).toBeNull();
    expect(modeler.importXML).not.toHaveBeenCalled();
  });

  it('falls back to the full render when the canvas changed an extension', async () => {
    const { run, modeler } = await setup((written) => written.replace('assignee="= foo"', 'assignee="= changed"'));
    const failure = await run();
    expect(failure?.code).toBe(FALLBACK.mismatch);
    expect(failure?.detail).toContain('engine data element UserTask_1');
    // The canvas goes back to what it showed before the ops.
    expect(modeler.importXML).toHaveBeenCalledWith('<before/>');
  });

  it('falls back when the canvas dropped the extension elements', async () => {
    const { run } = await setup((written) => written.replace(/<bpmn:extensionElements>[\s\S]*?<\/bpmn:extensionElements>/g, ''));
    expect((await run())?.code).toBe(FALLBACK.mismatch);
  });
});
