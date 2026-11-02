import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/store/useAppStore';
import { useFormsStore } from '@/features/forms/formsStore';
import type { EngineIssue } from '@/lib/engineLint/engineLint';
import { showEngineIssue } from './showEngineIssue';

const issue = (elementId: string, entryIds: string[]): EngineIssue => ({
  elementId,
  entryIds,
  code: 'c7.calledElementRequired',
  severity: 'error',
  rule: 'x',
  message: 'raw',
  params: { element: 'A' },
});

function fakeModeler(shapes: Record<string, { id: string; parent?: unknown }>) {
  const selection = { select: vi.fn() };
  const eventBus = { fire: vi.fn() };
  const services: Record<string, unknown> = { selection, eventBus, elementRegistry: { get: (id: string) => shapes[id] } };
  return { modeler: { get: (name: string) => services[name] }, selection, eventBus };
}

beforeEach(() => {
  vi.useFakeTimers();
  useAppStore.setState({ propertiesPanelCollapsed: true });
  useFormsStore.setState({ tab: 'form' });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('showEngineIssue', () => {
  it('selects the step, opens the card on its Properties tab and points the panel at the field', () => {
    const { modeler, selection, eventBus } = fakeModeler({ A: { id: 'A', parent: {} } });
    expect(showEngineIssue(modeler, issue('A', ['calledElement', 'second']))).toBe(true);
    expect(selection.select).toHaveBeenCalledWith({ id: 'A', parent: {} });
    expect(useAppStore.getState().propertiesPanelCollapsed).toBe(false);
    expect(useFormsStore.getState().tab).toBe('properties');
    expect(eventBus.fire).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(eventBus.fire).toHaveBeenCalledWith('propertiesPanel.showEntry', { id: 'calledElement', focus: true });
  });

  it('selects nothing for the diagram root, so the panel shows the process, and only selects when there is no field', () => {
    const { modeler, selection, eventBus } = fakeModeler({ P: { id: 'P' } });
    expect(showEngineIssue(modeler, issue('P', []))).toBe(true);
    expect(selection.select).toHaveBeenCalledWith(null);
    vi.runAllTimers();
    expect(eventBus.fire).not.toHaveBeenCalled();
  });

  it('says so when the step is gone or there is no modeler', () => {
    const { modeler, selection } = fakeModeler({});
    expect(showEngineIssue(modeler, issue('A', ['x']))).toBe(false);
    expect(selection.select).not.toHaveBeenCalled();
    expect(showEngineIssue(null, issue('A', ['x']))).toBe(false);
  });
});
