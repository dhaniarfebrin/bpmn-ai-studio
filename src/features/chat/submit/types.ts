import type BpmnModeler from 'bpmn-js/lib/Modeler';
import type { ExecutionTarget } from '@/lib/bpmnModdle';
import type { DmnChangeResult } from '@/lib/dmn/dmnTransport';
import type { FormsInput } from '@/lib/forms/formChatContext';
import type { RouteDecision } from '@/lib/routing/routeRequest';
import type { RichGraph } from '@/lib/richGraphSchema';
import type { ChatMessage, CompletionNotice, RequestConfirmation } from '../types';

// Everything one prompt submission needs from the hook, without React.
export type SubmitContext = {
  modeler: BpmnModeler;
  signal: AbortSignal;
  model: string;
  onProgress: (progress: { elements: number }) => void;
  // Pins a status label over the elapsed timer until released.
  holdStatus: (text: string) => void;
  releaseStatus: () => void;
  requestConfirmation: RequestConfirmation;
  updateMessages: (updater: (prev: ChatMessage[]) => ChatMessage[]) => void;
  notify: (notice: Omit<CompletionNotice, 'id'>) => void;
};

// What the user sees besides the diagram, read when the request is sent; the answer call gets it as [SCREEN] and [FORMS].
export type ChatScreen = {
  diagramName: string;
  // The warnings the Issues popover shows, as the user reads them.
  warnings: string[];
  forms: FormsInput;
  // Task ids with an AI draft that waits for Apply or Discard.
  reviewIds: string[];
};

// The decisions of the open diagram and the Decisions workspace, read when the request is sent. The router, the answer
// call ([DECISIONS]) and the decision change call all work from this; none of them reads a store.
export type ChatDecisions = {
  // The stored decisions; null while the diagram has none.
  xml: string | null;
  target: ExecutionTarget;
  workspaceOpen: boolean;
  // Ids picked in the workspace (decision, row, column) and the chip labels the user sees for them.
  selectedIds: string[];
  selectedLabels: string[];
  // Names of the decisions, and the names of the Business Rule Tasks that call each one (by decision id).
  names: string[];
  usedBy: Record<string, string[]>;
  // Process variable names from the forms, so a new decision fits the process.
  variables: string[];
  diagramName: string;
};

// What the canvas shows, owned by useAppliedCanvas. Graph and XML can be
// written separately because some callers set the graph before awaiting the XML.
export type AppliedCanvas = {
  // The graph the canvas currently shows; only updated when the modeler is in sync.
  graph: () => RichGraph | null;
  // XML last written by us; a mismatch means the user edited the canvas manually.
  xml: () => string | null;
  commitApplied: (graph: RichGraph | null, xml: string | null) => void;
  commitGraph: (graph: RichGraph) => void;
  commitXml: (xml: string | null) => void;
};

// Hook state the submit steps read and write.
export type CanvasSync = {
  applied: AppliedCanvas;
  saveSnapshot: (xml: string | null, graph: RichGraph | null, label: string, arranged?: boolean) => void;
  setRichGraph: (graph: RichGraph) => void;
  clearRedo: () => void;
};

export type ModelOutcome =
  | { kind: 'cancelled' }
  | { kind: 'answer'; text: string }
  // The request is ambiguous: ask, change nothing.
  | { kind: 'clarify'; question: string; options: string[] }
  | { kind: 'image-declined' }
  | { kind: 'image'; graph: RichGraph }
  // frozen: how many out-of-scope items the freeze guard kept unchanged. chain: the decisions the request also needs
  // ("both"): once the diagram is stored, the caller writes them and links them to their Business Rule Tasks.
  | { kind: 'graph'; graph: RichGraph; frozen?: number; chain?: RouteDecision[] }
  // The model changed decisions; nothing is stored yet. `brtId`: the one Business Rule Task selected, which a new decision links to.
  // `steps`: the decisions the router named; each new one links to its Business Rule Task (by id, else by name).
  | { kind: 'decisions'; result: Extract<DmnChangeResult, { kind: 'applied' }>; brtId?: string; steps?: RouteDecision[] };

// 'applied', 'declined' and 'no-change' already posted their chat message;
// 'no-change' wrote nothing because the result equals the base. 'failed' carries
// the render error text for the hook to show with a retry. 'applied' from an
// edit carries the canvas ids to highlight and the "Changed: ..." line for the
// reply; the image path has neither.
export type ApplyOutcome =
  | { kind: 'cancelled' }
  | { kind: 'declined' }
  | { kind: 'failed'; renderError: string }
  | { kind: 'no-change' }
  | { kind: 'applied'; changedIds?: string[]; changedSummary?: string };
