import type { ExecutionTarget } from './bpmnModdle';
import type { MessageKey } from '@/i18n';

/** Everything the Export menu needs to decide what is offered. */
export interface ExportState {
  hasDiagram: boolean;
  hasDecisions: boolean;
  target: ExecutionTarget;
  /** User Tasks in the diagram now. */
  userTaskCount: number;
  /** User Tasks in the diagram that have a form; a form of a deleted task does not count. */
  formCount: number;
}

export type ExportItem = 'bpmn' | 'svg' | 'png' | 'dmn' | 'reqdoc' | 'video' | 'zip';

export interface Gate {
  enabled: boolean;
  /** i18n key of why the item is off. */
  reason?: MessageKey;
}

const ok: Gate = { enabled: true };
const off = (reason: MessageKey): Gate => ({ enabled: false, reason });

/** One place that says which Export items are on, and why one is off. Pure. */
export function exportGate(state: ExportState, item: ExportItem): Gate {
  switch (item) {
    case 'bpmn':
    case 'svg':
    case 'png':
      return ok;
    case 'dmn':
      return state.hasDecisions ? ok : off('export.reason.noDecisions');
    case 'reqdoc':
      return state.hasDiagram ? ok : off('export.reason.noDiagram');
    case 'video':
      if (!state.hasDiagram) return off('export.reason.noDiagram');
      // A diagram without a User Task has nothing to make a form for, so the film is not held back.
      return state.userTaskCount === 0 || state.formCount > 0 ? ok : off('export.reason.noForm');
    case 'zip':
      if (!state.hasDiagram) return off('export.reason.noDiagram');
      if (state.target === 'none') return off('export.reason.pickEngine');
      return state.formCount > 0 ? ok : off('export.reason.noForm');
  }
}
