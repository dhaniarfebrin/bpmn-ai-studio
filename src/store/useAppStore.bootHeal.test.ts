import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RichGraph } from '@/lib/richGraphSchema';

const stamp = '2026-01-01T00:00:00.000Z';

// Saved by an older build: the model gave a message the id of a User Task, and the canvas drew the task as pack_order_2.
function rawGraph(): RichGraph {
  return {
    version: 1,
    description: 'Orders',
    meta: { createdAt: stamp, updatedAt: stamp, originalPrompt: '', editHistory: [] },
    process: { id: 'process_1', name: 'Orders', kind: 'process' },
    lanes: [{ id: 'Lane_1', name: 'Staff', order: 0 }],
    messages: [{ id: 'pack_order', name: 'Order' }],
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Start', laneId: 'Lane_1' },
      { id: 'pack_order', type: 'bpmn:UserTask', name: 'Pack order', laneId: 'Lane_1' },
      { id: 'end', type: 'bpmn:EndEvent', name: 'End', laneId: 'Lane_1' },
    ],
    flows: [
      { id: 'f1', from: 'start', to: 'pack_order', kind: 'sequence' },
      { id: 'f2', from: 'pack_order', to: 'end', kind: 'sequence' },
    ],
  };
}

// A fresh module graph per test: the store reads storage once, when it is created.
async function boot() {
  vi.resetModules();
  const { useAppStore } = await import('./useAppStore');
  const forms = await import('@/lib/forms/formStorage');
  const storage = await import('@/lib/richGraphStorage');
  return { useAppStore, forms, storage };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('the stored graph at boot', () => {
  it('is the graph the canvas draws, and its forms follow the renamed task', async () => {
    const seed = await boot();
    seed.storage.saveRichGraph(rawGraph());
    const { createFormSpec } = await import('@/lib/forms/formSpec');
    seed.forms.saveForm(createFormSpec('pack_order', { fields: [] }), 'Pack order');

    const { useAppStore, forms, storage } = await boot();

    const graph = useAppStore.getState().richGraph;
    expect(graph?.elements.map((e) => e.id)).toEqual(['start', 'pack_order_2', 'end']);
    expect(graph?.messages?.map((m) => m.id)).toEqual(['pack_order']);
    const state = forms.loadForms();
    expect(Object.keys(state.forms)).toEqual(['pack_order_2']);
    expect(state.forms.pack_order_2.taskId).toBe('pack_order_2');
    // Persisted in the same step, so the next boot starts from the same ids.
    expect(storage.loadRichGraph()?.elements.map((e) => e.id)).toEqual(['start', 'pack_order_2', 'end']);
  });

  it('boots the same again once healed, with no form lost', async () => {
    const seed = await boot();
    seed.storage.saveRichGraph(rawGraph());
    const { createFormSpec } = await import('@/lib/forms/formSpec');
    seed.forms.saveForm(createFormSpec('pack_order', { fields: [] }), 'Pack order');
    await boot();

    const { useAppStore, forms } = await boot();

    expect(useAppStore.getState().richGraph?.elements.map((e) => e.id)).toEqual(['start', 'pack_order_2', 'end']);
    expect(Object.keys(forms.loadForms().forms)).toEqual(['pack_order_2']);
  });

  it('leaves a clean graph exactly as stored, and writes nothing', async () => {
    const clean: RichGraph = { ...rawGraph(), messages: undefined, elements: rawGraph().elements.map((e) => (e.id === 'pack_order' ? { ...e, id: 'pack' } : e)), flows: [] };
    const seed = await boot();
    seed.storage.saveRichGraph(clean);
    const before = localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('bpmn-studio.richGraph.v2')) as string);

    const { useAppStore } = await boot();

    expect(useAppStore.getState().richGraph?.elements.map((e) => e.id)).toEqual(['start', 'pack', 'end']);
    const after = localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('bpmn-studio.richGraph.v2')) as string);
    expect(after).toBe(before);
  });

  it('boots empty without a stored graph', async () => {
    const { useAppStore } = await boot();
    expect(useAppStore.getState().richGraph).toBeNull();
  });
});
