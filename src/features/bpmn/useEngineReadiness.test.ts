import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createModdle } from '@/lib/bpmnModdle';
import { importBpmnXml } from '@/lib/bpmnImport';
import { fillPlaceholders } from '@/lib/enginePlaceholders';
import partialC8 from '@/lib/fixtures/smoke/partial-c8.bpmn?raw';
import { NO_READINESS, useAppStore } from '@/store/useAppStore';
import { buildDiagramXml } from './canvasSync';
import { attachEngineReadiness, READINESS_DEBOUNCE_MS, type ReadinessModeler } from './useEngineReadiness';

// A modeler stand-in: it holds an XML, serves it back and emits the two events the check listens to.
function fakeModeler(initial: string) {
  const handlers = new Map<string, Set<() => void>>();
  const state = { xml: initial };
  const modeler: ReadinessModeler & { emit(event: string): void; state: typeof state } = {
    state,
    saveXML: async () => ({ xml: state.xml }),
    getDefinitions: () => definitions,
    on: (event, handler) => {
      if (!handlers.has(event)) handlers.set(event, new Set());
      handlers.get(event)!.add(handler);
    },
    off: (event, handler) => void handlers.get(event)?.delete(handler),
    emit: (event) => handlers.get(event)?.forEach((handler) => handler()),
  };
  let definitions: unknown = null;
  return {
    modeler,
    async setXml(xml: string) {
      state.xml = xml;
      definitions = (await createModdle('c8').fromXML(xml)).rootElement;
    },
  };
}

async function filledXml() {
  const { graph } = await importBpmnXml(partialC8, 'partial-c8.bpmn');
  return (await buildDiagramXml(fillPlaceholders(graph).graph)).xml;
}

const wait = async () => {
  // Real timers: the debounce, then the async import and lint.
  await new Promise((resolve) => setTimeout(resolve, READINESS_DEBOUNCE_MS + 50));
  await vi.waitFor(() => expect(useAppStore.getState().engineReadiness).not.toBe(NO_READINESS), { timeout: 3000 });
};

beforeEach(() => {
  useAppStore.setState({ engineReadiness: NO_READINESS, assistantBusy: false });
});
afterEach(() => {
  useAppStore.setState({ engineReadiness: NO_READINESS, assistantBusy: false });
});

describe('attachEngineReadiness', () => {
  it('measures the live canvas after the quiet time and clears on teardown', async () => {
    const xml = await filledXml();
    const fake = fakeModeler(xml);
    await fake.setXml(xml);
    const detach = attachEngineReadiness(fake.modeler, 'c8');
    fake.modeler.emit('import.done');
    expect(useAppStore.getState().engineReadiness).toBe(NO_READINESS);
    await wait();
    const { placeholders, issues } = useAppStore.getState().engineReadiness;
    expect(placeholders?.length).toBeGreaterThan(0);
    expect(Array.isArray(issues)).toBe(true);
    detach();
    expect(useAppStore.getState().engineReadiness).toBe(NO_READINESS);
  });

  it('sees a panel edit that replaced the placeholders without a graph update', async () => {
    const xml = await filledXml();
    const fake = fakeModeler(xml);
    await fake.setXml(xml);
    const detach = attachEngineReadiness(fake.modeler, 'c8');
    fake.modeler.emit('import.done');
    await wait();
    const before = useAppStore.getState().engineReadiness.placeholders ?? [];
    expect(before.some((item) => item.id === 'ServiceRetries')).toBe(true);

    // The user typed real values over every placeholder.
    const edited = xml.replace(/<zeebe:taskDefinition type="placeholder"/g, '<zeebe:taskDefinition type="real-worker"');
    expect(edited).not.toBe(xml);
    await fake.setXml(edited);
    fake.modeler.emit('commandStack.changed');
    await new Promise((resolve) => setTimeout(resolve, READINESS_DEBOUNCE_MS + 250));
    await vi.waitFor(() => {
      const after = useAppStore.getState().engineReadiness.placeholders ?? [];
      expect(after.some((item) => item.id === 'ServiceRetries')).toBe(false);
      expect(after.length).toBe(before.length - 1);
    }, { timeout: 3000 });
    detach();
  });

  it('does nothing for plain BPMN', async () => {
    const fake = fakeModeler('<x/>');
    const detach = attachEngineReadiness(fake.modeler, 'none');
    fake.modeler.emit('import.done');
    await new Promise((resolve) => setTimeout(resolve, READINESS_DEBOUNCE_MS + 100));
    expect(useAppStore.getState().engineReadiness).toBe(NO_READINESS);
    detach();
  });

  it('waits while the assistant is busy and stops after teardown', async () => {
    const xml = await filledXml();
    const fake = fakeModeler(xml);
    await fake.setXml(xml);
    useAppStore.setState({ assistantBusy: true });
    const detach = attachEngineReadiness(fake.modeler, 'c8');
    fake.modeler.emit('import.done');
    await new Promise((resolve) => setTimeout(resolve, READINESS_DEBOUNCE_MS + 200));
    expect(useAppStore.getState().engineReadiness).toBe(NO_READINESS);
    detach();
    useAppStore.setState({ assistantBusy: false });
    await new Promise((resolve) => setTimeout(resolve, READINESS_DEBOUNCE_MS + 200));
    expect(useAppStore.getState().engineReadiness).toBe(NO_READINESS);
  });
});
