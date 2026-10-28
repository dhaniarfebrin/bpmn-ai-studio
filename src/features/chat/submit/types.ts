import type BpmnModeler from 'bpmn-js/lib/Modeler';
import type { RichGraph } from '@/lib/richGraphSchema';
import type { ChatMessage, CompletionNotice } from '../types';
import type { ConfirmRequest } from '../components/ConfirmDialog';

// Everything one prompt submission needs from the hook, without React.
export type SubmitContext = {
  modeler: BpmnModeler;
  signal: AbortSignal;
  model: string;
  onProgress: (progress: { elements: number }) => void;
  // Pins a status label over the elapsed timer until released.
  holdStatus: (text: string) => void;
  releaseStatus: () => void;
  requestConfirmation: (request: Omit<ConfirmRequest, 'id'>) => Promise<boolean>;
  updateMessages: (updater: (prev: ChatMessage[]) => ChatMessage[]) => void;
  notify: (notice: Omit<CompletionNotice, 'id'>) => void;
};

// Hook state the apply step reads and writes; the refs stay owned by the hook.
export type CanvasSync = {
  appliedGraphRef: { current: RichGraph | null };
  appliedXmlRef: { current: string | null };
  saveSnapshot: (xml: string | null, graph: RichGraph | null, label: string) => void;
  setRichGraph: (graph: RichGraph) => void;
  clearRedo: () => void;
};

export type ModelOutcome =
  | { kind: 'cancelled' }
  | { kind: 'answer'; text: string }
  | { kind: 'image-declined' }
  | { kind: 'image'; graph: RichGraph }
  | { kind: 'graph'; graph: RichGraph };

// 'applied' and 'declined' already posted their chat message; 'failed' carries
// the render error text for the hook to show with a retry.
export type ApplyOutcome =
  | { kind: 'cancelled' }
  | { kind: 'declined' }
  | { kind: 'failed'; renderError: string }
  | { kind: 'applied' };
