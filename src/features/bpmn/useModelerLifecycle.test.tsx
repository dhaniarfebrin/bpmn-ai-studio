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
vi.mock('bpmn-js-properties-panel', () => ({
  BpmnPropertiesPanelModule: {},
  BpmnPropertiesProviderModule: {},
}));

beforeAll(stubSvg);
afterEach(() => {
  cleanup();
  useAppStore.setState({ richGraph: null });
});

const attachDraft = () => () => {};

type Context = ReturnType<typeof useBpmnModeler>;
// Filled by Host once it mounted; the tests read the live context from here.
const holder: { context: Context } = { context: undefined as unknown as Context };

function Host() {
  const { containerRef, propertiesPanelRef } = useModelerLifecycle(attachDraft);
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
});
