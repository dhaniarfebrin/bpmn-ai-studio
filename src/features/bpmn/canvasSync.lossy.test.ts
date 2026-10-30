import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RichGraph } from '@/lib/richGraphSchema';
import { useAppStore } from '@/store/useAppStore';
import { buildDiagramXml, renderToModeler } from './canvasSync';

// A target that cannot be written: the reference points at nothing.
const graph = (target?: RichGraph['target']): RichGraph => ({
  version: 1,
  description: 'Pay',
  meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: '', editHistory: [] },
  process: { id: 'P', name: 'Pay', kind: 'process' },
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'Start' },
    { id: 'Task_1', type: 'bpmn:ServiceTask', name: 'Pay invoice', ext: { props: { errorRef: { $ref: 'Missing' } } } },
    { id: 'E', type: 'bpmn:EndEvent', name: 'End' },
  ],
  flows: [
    { id: 'F1', from: 'S', to: 'Task_1', kind: 'sequence' },
    { id: 'F2', from: 'Task_1', to: 'E', kind: 'sequence' },
  ],
  ...(target ? { target } : {}),
});

function modeler() {
  const services: Record<string, unknown> = {
    elementRegistry: { getAll: () => [] },
    commandStack: { clear: vi.fn() },
    canvas: { viewbox: vi.fn(() => ({ inner: { x: 0, y: 0, width: 100, height: 100 }, outer: { width: 800, height: 600 } })) },
  };
  return { importXML: vi.fn(async () => ({})), saveXML: vi.fn(async () => ({ xml: '<canvas/>' })), get: (name: string) => services[name] };
}

beforeEach(() => useAppStore.getState().resetEngineLossy());

describe('engine data that cannot be written', () => {
  it('comes back from the build, so the caller can show it', async () => {
    const built = await buildDiagramXml(graph('c7'));
    expect(built.lossy?.some((entry) => entry.includes('Missing'))).toBe(true);
  });

  it('reaches the user once the diagram is on the canvas, by element name', async () => {
    await renderToModeler(modeler(), graph('c7'));
    const items = useAppStore.getState().engineLossy;
    expect(items).toHaveLength(1);
    expect(items[0]).toContain('"Pay invoice"');
    expect(items[0]).toContain('Missing');
  });

  it('is not shown for a plain BPMN diagram, and not when the render failed', async () => {
    await renderToModeler(modeler(), graph());
    expect(useAppStore.getState().engineLossy).toEqual([]);

    const failing = modeler();
    failing.importXML.mockRejectedValueOnce(new Error('boom'));
    await expect(renderToModeler(failing, graph('c7'))).rejects.toThrow('boom');
    expect(useAppStore.getState().engineLossy).toEqual([]);
  });
});
