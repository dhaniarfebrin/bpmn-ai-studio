import { describe, expect, it } from 'vitest';
import { exportGate, type ExportItem, type ExportState } from './exportGate';

const full: ExportState = { hasDiagram: true, hasDecisions: true, target: 'c8', userTaskCount: 2, formCount: 1 };
const gate = (item: ExportItem, patch: Partial<ExportState> = {}) => exportGate({ ...full, ...patch }, item);

describe('exportGate', () => {
  it('turns every item on when everything exists', () => {
    for (const item of ['bpmn', 'svg', 'png', 'dmn', 'reqdoc', 'video', 'zip'] as const)
      expect(gate(item)).toEqual({ enabled: true });
  });

  it('keeps the plain image and BPMN exports always on', () => {
    for (const item of ['bpmn', 'svg', 'png'] as const)
      expect(gate(item, { hasDiagram: false, target: 'none', formCount: 0 }).enabled).toBe(true);
  });

  it('needs decisions for DMN and a diagram for the requirements document', () => {
    expect(gate('dmn', { hasDecisions: false })).toEqual({ enabled: false, reason: 'export.reason.noDecisions' });
    expect(gate('reqdoc', { hasDiagram: false })).toEqual({ enabled: false, reason: 'export.reason.noDiagram' });
  });

  it('needs a diagram and a form for the video', () => {
    expect(gate('video', { hasDiagram: false }).reason).toBe('export.reason.noDiagram');
    expect(gate('video', { formCount: 0 })).toEqual({ enabled: false, reason: 'export.reason.noForm' });
  });

  it('lets the video through when the diagram has no User Task at all', () => {
    expect(gate('video', { userTaskCount: 0, formCount: 0 }).enabled).toBe(true);
  });

  it('does not count a form of a deleted task', () => {
    // formCount only counts forms of tasks still in the diagram: 0 here although an orphan exists.
    expect(gate('video', { userTaskCount: 1, formCount: 0 }).enabled).toBe(false);
  });

  it('turns the zip off with a reason: no diagram, no engine, no form', () => {
    expect(gate('zip', { hasDiagram: false }).reason).toBe('export.reason.noDiagram');
    expect(gate('zip', { target: 'none' })).toEqual({ enabled: false, reason: 'export.reason.pickEngine' });
    expect(gate('zip', { formCount: 0 }).reason).toBe('export.reason.noForm');
    expect(gate('zip', { target: 'c7' }).enabled).toBe(true);
  });

  it('keeps the zip off with no User Task even when the video stays on', () => {
    expect(gate('zip', { userTaskCount: 0, formCount: 0 }).enabled).toBe(false);
  });
});
