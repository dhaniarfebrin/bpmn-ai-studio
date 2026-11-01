import { describe, expect, it } from 'vitest';
import { applyGraphEditPlan, PlanApplyError } from './richGraphOps';
import { RichGraph } from './richGraphSchema';

const base = RichGraph.parse({
  version: 1,
  description: 'x',
  meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: 'x', editHistory: [] },
  process: { id: 'P', name: 'P', kind: 'process' },
  elements: [
    { id: 's', type: 'bpmn:StartEvent', name: 'S' },
    { id: 'e', type: 'bpmn:EndEvent', name: 'E' },
  ],
  flows: [{ id: 'f1', from: 's', to: 'e' }],
});

describe('applyGraphEditPlan new ids', () => {
  it('rejects a created element id that is not an XML name', () => {
    const plan = {
      ops: [{ kind: 'create-element' as const, element: { id: 't" camunda:class="x', type: 'bpmn:Task' as const, name: 'T' } }],
    };
    expect(() => applyGraphEditPlan(base, plan)).toThrow(PlanApplyError);
  });

  it('rejects a created flow, pool and lane id that is not an XML name', () => {
    expect(() =>
      applyGraphEditPlan(base, { ops: [{ kind: 'create-flow', flow: { id: 'f 2', from: 's', to: 'e', kind: 'sequence' } }] }),
    ).toThrow(/valid XML name/);
    expect(() =>
      applyGraphEditPlan(base, { ops: [{ kind: 'create-pool', pool: { id: 'p 1', name: 'P' } }] }),
    ).toThrow(/valid XML name/);
    expect(() =>
      applyGraphEditPlan(base, { ops: [{ kind: 'create-lane', lane: { id: 'l 1', name: 'L', order: 0 } }] }),
    ).toThrow(/valid XML name/);
  });

  it('still creates an element with a valid id', () => {
    const next = applyGraphEditPlan(base, {
      ops: [{ kind: 'create-element', element: { id: 't2', type: 'bpmn:Task', name: 'T' } }],
    });
    expect(next.elements.map((el) => el.id)).toContain('t2');
  });

  it('rejects a numeric id as a plan error, not a TypeError', () => {
    const plan = { ops: [{ kind: 'create-element', element: { id: 5, type: 'bpmn:Task', name: 'T' } }] } as never;
    expect(() => applyGraphEditPlan(base, plan)).toThrow(PlanApplyError);
  });
});
