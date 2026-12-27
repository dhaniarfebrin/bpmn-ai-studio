import type { DocTemplate } from '@/lib/reqdoc/model';
import type { StickyRoute } from '@/lib/routing/stickyRoute';
import type { InterviewState } from './interview';
import type { OutlineState } from './outline';
import type { Finding } from './submit/findings';

export type ChangeKind = 'added' | 'removed' | 'updated' | 'renamed' | 'other';
export type ChangeItem = { kind: ChangeKind; text: string };

export type ChatMessage = {
  role: 'user' | 'assistant';
  display: string;
  payload: string;
  // An assistant question about an ambiguous request; each option resends the prompt.
  clarify?: { prompt: string; options: string[] };
  // Changes an answer recommends; each is a button that sends it as a new request.
  suggestions?: string[];
  // Problems a check of the diagram found; each is a card with "Show on diagram" and "Apply".
  findings?: Finding[];
  // What an applied edit changed, for the reader only; the model gets `payload`.
  changes?: ChangeItem[];
  // A user request cancelled before any reply. UI only: it adds no chat line, so the model's history is unchanged.
  cancelled?: boolean;
  // User messages only: what was selected on the canvas when it was sent, as labels. No ids.
  selection?: string[];
  // An assistant reply about decisions: the decision the "View table" button opens.
  openDecision?: string;
  // An assistant reply about forms: the task whose form the "Open form" button opens in the workspace. With
  // `openFormReview` the button is "Review" (the AI draft of that task waits for Apply or Discard).
  openForm?: string;
  openFormReview?: boolean;
  // An assistant reply about the requirements document: the template the "Open document" button opens it on.
  openReqdoc?: DocTemplate;
  // An assistant reply of a form or decisions turn. The next user turn, when short, continues that route.
  route?: StickyRoute;
  // An assistant question of the interview mode: the next user turn answers it.
  interview?: InterviewState;
  // An assistant outline of a diagram not drawn yet: the next user turn accepts, corrects or skips it.
  outline?: OutlineState;
};


export type CompletionNotice = {
  id: number;
  kind: 'diagram-generated' | 'diagram-updated' | 'no-change' | 'answer' | 'import' | 'restore';
  title: string;
  detail?: string;
};

export interface ConfirmRequest {
  id: string;
  title: string;
  description: string;
  details?: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

export type RequestConfirmation = (request: Omit<ConfirmRequest, 'id'>) => Promise<boolean>;
