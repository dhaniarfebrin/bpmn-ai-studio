import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RichGraph } from '@/lib/richGraphSchema';
import { diffGraphs } from '@/lib/graphDiff';
import { changedShapeIds, highlightChanges } from './highlightChanges';

// A fake canvas: markers live in a map, the bus fires named events.
function fakeModeler(existing: string[]) {
  const markers = new Map<string, Set<string>>();
  const handlers = new Map<string, Set<() => void>>();
  const services: Record<string, unknown> = {
    canvas: {
      addMarker: (id: string, cls: string) => {
        if (!existing.includes(id)) throw new Error(`no element ${id}`);
        markers.set(id, (markers.get(id) ?? new Set()).add(cls));
      },
      removeMarker: (id: string, cls: string) => markers.get(id)?.delete(cls),
    },
    elementRegistry: { get: (id: string) => (existing.includes(id) ? { id } : undefined) },
    eventBus: {
      on: (event: string, fn: () => void) => {
        handlers.set(event, (handlers.get(event) ?? new Set()).add(fn));
      },
      off: (event: string, fn: () => void) => handlers.get(event)?.delete(fn),
    },
  };
  return {
    modeler: { get: (name: string) => services[name] },
    marked: () => [...markers].filter(([, set]) => set.has('ai-changed')).map(([id]) => id).sort(),
    fire: (event: string) => handlers.get(event)?.forEach((fn) => fn()),
    listeners: () => [...handlers.values()].reduce((sum, set) => sum + set.size, 0),
  };
}

describe('highlightChanges', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('marks existing shapes only and skips ids that are not on the canvas', () => {
    const fake = fakeModeler(['a', 'b']);
    highlightChanges(fake.modeler, ['a', 'b', 'gone', 'a']);
    expect(fake.marked()).toEqual(['a', 'b']);
  });

  it('removes the markers after the timeout and drops its listeners', () => {
    const fake = fakeModeler(['a']);
    highlightChanges(fake.modeler, ['a'], 6000);
    vi.advanceTimersByTime(5999);
    expect(fake.marked()).toEqual(['a']);
    vi.advanceTimersByTime(1);
    expect(fake.marked()).toEqual([]);
    expect(fake.listeners()).toBe(0);
  });

  it('removes the markers on the next command', () => {
    const fake = fakeModeler(['a', 'b']);
    highlightChanges(fake.modeler, ['a', 'b']);
    fake.fire('commandStack.changed');
    expect(fake.marked()).toEqual([]);
    expect(fake.listeners()).toBe(0);
  });

  it.each(['diagram.clear', 'diagram.destroy'])('stops on %s without touching the canvas', (event) => {
    const fake = fakeModeler(['a']);
    highlightChanges(fake.modeler, ['a']);
    fake.fire(event);
    expect(fake.listeners()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cleanup removes markers, listeners and the timer, and is safe to repeat', () => {
    const fake = fakeModeler(['a']);
    const cleanup = highlightChanges(fake.modeler, ['a']);
    cleanup();
    cleanup();
    expect(fake.marked()).toEqual([]);
    expect(fake.listeners()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('never throws on a modeler without services and returns a no-op', () => {
    const cleanup = highlightChanges(
      { get: () => { throw new Error('no services'); } },
      ['a'],
    );
    expect(() => cleanup()).not.toThrow();
  });

  it('adds nothing and arms nothing for an empty id list', () => {
    const fake = fakeModeler(['a']);
    highlightChanges(fake.modeler, []);
    expect(fake.marked()).toEqual([]);
    expect(fake.listeners()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps the earlier markers when one id cannot be marked', () => {
    const fake = fakeModeler(['a', 'b']);
    // The registry knows 'x' but the canvas rejects it, like a detached shape.
    const services = fake.modeler.get('elementRegistry') as { get: (id: string) => unknown };
    const original = services.get;
    services.get = (id) => (id === 'x' ? { id } : original(id));
    highlightChanges(fake.modeler, ['a', 'x', 'b']);
    expect(fake.marked()).toEqual(['a', 'b']);
  });
});

function graph(): RichGraph {
  return {
    version: 1,
    description: 'd',
    meta: { createdAt: 't', updatedAt: 't', originalPrompt: '', editHistory: [] },
    process: { id: 'process_1', name: 'Order', kind: 'collaboration' },
    pools: [
      { id: 'Pool_1', name: 'Company' },
      { id: 'Pool_2', name: 'Client' },
    ],
    lanes: [
      { id: 'Lane_1', name: 'Sales', order: 0, poolId: 'Pool_1' },
      { id: 'Lane_2', name: 'Legal', order: 1, poolId: 'Pool_1' },
    ],
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Start', laneId: 'Lane_1' },
      { id: 'review', type: 'bpmn:UserTask', name: 'Review', laneId: 'Lane_1' },
      { id: 'end', type: 'bpmn:EndEvent', name: 'End', laneId: 'Lane_1' },
    ],
    flows: [
      { id: 'flow_1', from: 'start', to: 'review', kind: 'sequence' },
      { id: 'flow_2', from: 'review', to: 'end', kind: 'sequence' },
    ],
  };
}

function ids(prev: RichGraph, next: RichGraph): string[] {
  return changedShapeIds(prev, next, diffGraphs(prev, next).ops).sort();
}

describe('changedShapeIds', () => {
  it('lists created and updated elements and flows, not removed ones', () => {
    const prev = graph();
    const next: RichGraph = {
      ...graph(),
      elements: [
        { id: 'start', type: 'bpmn:StartEvent', name: 'Begin', laneId: 'Lane_1' },
        { id: 'end', type: 'bpmn:EndEvent', name: 'End', laneId: 'Lane_1' },
        { id: 'notify', type: 'bpmn:Task', name: 'Notify', laneId: 'Lane_1' },
      ],
      flows: [
        { id: 'flow_3', from: 'start', to: 'notify', kind: 'sequence' },
        { id: 'flow_2', from: 'notify', to: 'end', kind: 'sequence' },
      ],
    };
    // review and flow_1 are removed; flow_2 is re-routed.
    expect(ids(prev, next)).toEqual(['flow_2', 'flow_3', 'notify', 'start']);
  });

  it('is empty when nothing changed', () => {
    expect(ids(graph(), graph())).toEqual([]);
  });

  it('adds the pool shape for a renamed pool, by its canvas id', () => {
    const next = { ...graph(), pools: [{ id: 'Pool_1', name: 'Company' }, { id: 'Pool_2', name: 'Customer' }] };
    expect(ids(graph(), next)).toEqual(['Participant_2']);
  });

  it('adds a new lane and a renamed lane, not their pools', () => {
    const next = {
      ...graph(),
      lanes: [
        { id: 'Lane_1', name: 'Sales team', order: 0, poolId: 'Pool_1' },
        { id: 'Lane_2', name: 'Legal', order: 1, poolId: 'Pool_1' },
        { id: 'Lane_3', name: 'Finance', order: 2, poolId: 'Pool_2' },
      ],
    };
    expect(ids(graph(), next)).toEqual(['Lane_1', 'Lane_3']);
  });

  it('names the pool of a removed lane', () => {
    const next = { ...graph(), lanes: [graph().lanes![0]] };
    expect(ids(graph(), next)).toEqual(['Participant_1']);
  });

  it('marks the implicit pool for a process rename on a lanes-only graph', () => {
    const lanesOnly: RichGraph = { ...graph(), pools: undefined, lanes: [{ id: 'Lane_1', name: 'Sales', order: 0 }] };
    const renamed = { ...lanesOnly, process: { ...lanesOnly.process, name: 'Sales order' } };
    expect(ids(lanesOnly, renamed)).toEqual(['Participant_1']);
  });

  it('treats a removed lane without a pool id as belonging to the first pool', () => {
    const prev = { ...graph(), pools: [{ id: 'Pool_1', name: 'Company' }], lanes: [{ id: 'Lane_1', name: 'Sales', order: 0 }] };
    const withTwo = { ...prev, lanes: [...prev.lanes!, { id: 'Lane_2', name: 'Legal', order: 1 }] };
    expect(ids(withTwo, prev)).toEqual(['Participant_1']);
  });
});
