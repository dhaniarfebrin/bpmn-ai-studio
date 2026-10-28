export type ChatMessage = {
  role: 'user' | 'assistant';
  display: string;
  payload: string;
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
