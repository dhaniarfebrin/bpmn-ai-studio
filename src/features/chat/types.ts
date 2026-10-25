export type ChatMessage = {
  role: 'user' | 'assistant';
  display: string;
  payload: string;
};


export type CompletionNotice = {
  id: number;
  kind: 'diagram-generated' | 'diagram-updated' | 'answer' | 'import' | 'restore';
  title: string;
  detail?: string;
};
