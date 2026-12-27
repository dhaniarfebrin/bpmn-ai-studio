import type BpmnModeler from 'bpmn-js/lib/Modeler';
import type { ExecutionTarget } from '@/lib/bpmnModdle';
import type { DmnChangeResult } from '@/lib/dmn/dmnTransport';
import type { FormsInput } from '@/lib/forms/formChatContext';
import type { EditTarget } from '@/lib/forms/formEditApply';
import type { FormChangeResult } from '@/lib/forms/formEditTransport';
import type { DocTemplate } from '@/lib/reqdoc/model';
import type { RouteDecision } from '@/lib/routing/routeRequest';
import type { StickyRoute } from '@/lib/routing/stickyRoute';
import type { RichGraph } from '@/lib/richGraphSchema';
import type { InterviewNext, InterviewState } from '../interview';
import type { OutlineState } from '../outline';
import type { ChatMessage, CompletionNotice, RequestConfirmation } from '../types';
import type { Finding } from './findings';
import type { NotChanged } from './formBatches';

// Everything one prompt submission needs from the hook, without React.
export type SubmitContext = {
  modeler: BpmnModeler;
  signal: AbortSignal;
  // The Studio quota unit: one id per submission, sent with every model call it makes.
  studioMessageId: string;
  model: string;
  onProgress: (progress: { elements: number }) => void;
  // The answer while it is written; `runModel` passes on only what is safe to show.
  onAnswerText?: (text: string) => void;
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

// The form workspace, read when the request is sent; present only while it is open and the Decisions workspace is not.
// The router, the answer call ([FORMS]) and the form change call work from this; none of them reads a store.
export type ChatForms = {
  // The task whose form the workspace shows.
  openTaskId: string;
  // Ids of the fields picked in that form, and the chip labels the user sees for them.
  fieldIds: string[];
  fieldLabels: string[];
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
  saveSnapshot: (
    xml: string | null,
    graph: RichGraph | null,
    label: string,
    arranged?: boolean,
    // The canvas was empty: the restore point is the empty canvas, with no graph to keep.
    empty?: boolean,
  ) => void;
  setRichGraph: (graph: RichGraph) => void;
  clearRedo: () => void;
};

export type ModelOutcome =
  | { kind: 'cancelled' }
  // `route`: the answer or question belongs to a form or decisions turn, so a short follow-up continues it.
  // `suggestions`: up to 3 changes the answer recommends; each is a button that sends it as a new request.
  // `findings`: the problems a check of the diagram found; each is a card. They replace the suggestions.
  | { kind: 'answer'; text: string; route?: StickyRoute; suggestions?: string[]; findings?: Finding[] }
  // The request is ambiguous: ask, change nothing. `interview`: the question of the interview mode (options may be empty).
  // `outline`: the outline of a new diagram, shown before it is drawn.
  | { kind: 'clarify'; question: string; options: string[]; route?: StickyRoute; interview?: InterviewState; outline?: OutlineState }
  | { kind: 'image-declined' }
  | { kind: 'image'; graph: RichGraph }
  // frozen: how many out-of-scope items the freeze guard kept unchanged. chain: the decisions the request also needs
  // ("both"): once the diagram is stored, the caller writes them and links them to their Business Rule Tasks.
  // interview: an interview answer was applied; this is the question (or summary) that follows it.
  // request: an outline answer was drawn; the request it answers, which names the change instead of the pick.
  | { kind: 'graph'; graph: RichGraph; frozen?: number; chain?: RouteDecision[]; interview?: InterviewNext; request?: string }
  // The model changed decisions; nothing is stored yet. `brtId`: the one Business Rule Task selected, which a new decision links to.
  // `steps`: the decisions the router named; each new one links to its Business Rule Task (by id, else by name).
  | { kind: 'decisions'; result: Extract<DmnChangeResult, { kind: 'applied' }>; brtId?: string; steps?: RouteDecision[] }
  // The model changed forms; nothing is stored yet. `targets` hold the forms as the request read them. A request over the
  // per-call cap ran in batches: `result` is the batches that applied together, `notChanged` the forms that were left.
  | { kind: 'forms-change'; result: Extract<FormChangeResult, { kind: 'applied' }>; targets: EditTarget[]; notChanged?: NotChanged[] }
  // The request asks for whole forms: the generator writes a draft for review. Nothing is stored or called yet.
  | { kind: 'forms-generate'; taskIds: string[]; request: string }
  // A form request that was refused before any model call; the text is the reply. `review`: the button opens the draft, not the form.
  | { kind: 'forms-blocked'; text: string; openForm?: string; review?: boolean }
  // The request asks for the requirements document: code posts the reply and the button; no model call.
  | { kind: 'reqdoc'; template: DocTemplate };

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
