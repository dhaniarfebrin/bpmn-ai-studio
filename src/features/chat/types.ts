export type ChatMessage = {
  role: 'user' | 'assistant';
  display: string;
  payload: string;
};
