import { useEffect } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import type { ExecutionTarget } from '@/lib/bpmnModdle';
import type { RichGraph } from '@/lib/richGraphSchema';
import { useAppStore } from '@/store/useAppStore';
import { BpmnModelerProvider, useBpmnModeler } from './BpmnModelerContext';
import { stubSvg } from './testing/svgStubs';
import { useModelerLifecycle } from './useModelerLifecycle';

// The panel package only ships ES modules without file extensions, which vitest cannot load here.
// Each provider is a module with one named service, so a test can tell which providers a modeler got.
vi.mock('bpmn-js-properties-panel', () => ({
  BpmnPropertiesPanelModule: { __init__: ['propertiesPanel'], propertiesPanel: ['value', { registerProvider: () => {} }] },
  BpmnPropertiesProviderModule: {},
  CamundaPlatformPropertiesProviderModule: { __init__: ['c7Provider'], c7Provider: ['value', 'c7'] },
  ZeebePropertiesProviderModule: { __init__: ['c8Provider'], c8Provider: ['value', 'c8'] },
  CamundaPlatformTooltipProvider: {},
  ZeebeTooltipProvider: {},
}));

beforeAll(stubSvg);
afterEach(() => {
  cleanup();
  useAppStore.setState({ richGraph: null });
});

const attachDraft = () => () => {};
const attachReadiness = () => () => {};

type Context = ReturnType<typeof useBpmnModeler>;
// Filled by Host once it mounted; the tests read the live context from here.
const holder: { context: Context } = { context: undefined as unknown as Context };

function Host() {
  const { containerRef, propertiesPanelRef } = useModelerLifecycle(attachDraft, attachReadiness);
  const context = useBpmnModeler();
  useEffect(() => {
    holder.context = context;
  });
  return (
    <>
      <div ref={containerRef} />
      <div ref={propertiesPanelRef} />
    </>
  );
}

function mount(target?: ExecutionTarget) {
  const now = '2026-01-01T00:00:00.000Z';
  const graph: RichGraph | null = target
    ? {
        version: 1,
        description: 'd',
        meta: { createdAt: now, updatedAt: now, originalPrompt: '', editHistory: [] },
        process: { id: 'P', name: 'P', kind: 'process' },
        elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'S' }],
        flows: [],
        target,
      }
    : null;
  useAppStore.setState({ richGraph: graph });
  render(
    <BpmnModelerProvider>
      <Host />
    </BpmnModelerProvider>,
  );
}

function prefixes(modeler: BpmnModeler | null): string[] {
  const moddle = modeler?.get<{ getPackages: () => Array<{ prefix: string }> }>('moddle');
  return (moddle?.getPackages() ?? []).map((pkg) => pkg.prefix);
}

describe('useModelerLifecycle target', () => {
  it.each([
    ['c8', 'zeebe', 'camunda'],
    ['c7', 'camunda', 'zeebe'],
  ] as const)('a %s diagram gets a modeler that knows %s extensions', (target, known, other) => {
    mount(target);
    const names = prefixes(holder.context.getModeler());
    expect(names).toContain(known);
    expect(names).not.toContain(other);
  });

  it('a diagram without a target gets a plain modeler', () => {
    mount();
    expect(prefixes(holder.context.getModeler())).not.toContain('zeebe');
    expect(prefixes(holder.context.getModeler())).not.toContain('camunda');
  });

  it('keeps the modeler when the target already matches', () => {
    mount('c8');
    const first = holder.context.getModeler();
    expect(holder.context.ensureModelerTarget('c8')).toBeNull();
    expect(holder.context.getModeler()).toBe(first);
  });

  it('replaces the modeler for another target and reports the one it had', () => {
    mount('c8');
    const first = holder.context.getModeler();
    expect(holder.context.ensureModelerTarget('c7')).toBe('c8');
    const second = holder.context.getModeler();
    expect(second).not.toBe(first);
    expect(prefixes(second)).toContain('camunda');
    expect(prefixes(second)).not.toContain('zeebe');
    expect(holder.context.ensureModelerTarget('none')).toBe('c7');
    expect(prefixes(holder.context.getModeler())).not.toContain('camunda');
  });

  const service = (name: string) =>
    (holder.context.getModeler() as unknown as { get: (n: string, strict: boolean) => unknown }).get(name, false);

  it.each([
    ['c7', 'c7Provider', 'c8Provider'],
    ['c8', 'c8Provider', 'c7Provider'],
  ] as const)('a %s modeler has only its own panel provider and the engine behaviors', (target, own, other) => {
    mount(target);
    expect(service(own)).toBeTruthy();
    expect(service(other)).toBeFalsy();
    expect(service('behaviorsGate')).toEqual({ suspended: false });
  });

  it('a plain modeler has no engine provider and no behaviors', () => {
    mount();
    expect(service('c7Provider')).toBeFalsy();
    expect(service('c8Provider')).toBeFalsy();
    expect(service('behaviorsGate')).toBeFalsy();
  });

  it('a retarget swaps the providers with the modeler', () => {
    mount('c8');
    holder.context.ensureModelerTarget('c7');
    expect(service('c7Provider')).toBeTruthy();
    expect(service('c8Provider')).toBeFalsy();
    holder.context.ensureModelerTarget('none');
    expect(service('c7Provider')).toBeFalsy();
    expect(service('behaviorsGate')).toBeFalsy();
  });
});
