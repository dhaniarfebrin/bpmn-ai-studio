import { RichGraph } from './richGraphSchema';
import type { RichGraph as RichGraphType } from './richGraphSchema';

// Strip ```json ... ``` fences and find outermost JSON object.
// Shared by llmTransport (production) and selfcheck (no store dependency).
export function extractJson(text: string): string {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) return fence[1].trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) return text.slice(start, end + 1);
  return text.trim();
}

export function parseRichGraph(text: string): RichGraphType {
  const json = extractJson(text);
  const raw = JSON.parse(json);
  return RichGraph.parse(raw);
}
