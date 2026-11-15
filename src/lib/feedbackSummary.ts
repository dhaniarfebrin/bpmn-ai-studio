import type { DiagnosticEntry } from './diagnostics';
import type { RichGraph } from './richGraphSchema';
import { dropOpaque, stripForEdit } from './richGraphStrip';

const MAX_DIAGNOSTICS = 10;
const MAX_DETAIL = 120;
const MAX_GRAPH = 20_000;

export interface FeedbackInput {
  message: string;
  includeDiagram: boolean;
  graph: RichGraph | null;
  diagnostics: readonly DiagnosticEntry[];
  locale: string;
  provider: string;
  userAgent: string;
  appVersion: string;
}

/** Provider keys must never leave the browser, even if one slipped into a diagnostic. */
function redact(text: string): string {
  return text.replace(/sk-[A-Za-z0-9_-]{8,}/g, 'sk-…');
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/**
 * Plain-text report a tester pastes into the feedback form. Diagram content is included
 * only on request; everything else is the local diagnostics log and environment.
 */
export function buildFeedbackSummary(input: FeedbackInput): string {
  const lines = [input.message.trim() || '(no message)', ''];

  lines.push('--- Diagnostics (last 10) ---');
  const recent = input.diagnostics.slice(-MAX_DIAGNOSTICS);
  if (recent.length === 0) lines.push('none');
  for (const entry of recent) {
    const line = `${entry.at} ${entry.level} ${entry.message}`;
    lines.push(entry.detail ? `${line} | ${clip(entry.detail, MAX_DETAIL)}` : line);
  }

  lines.push('', '--- Environment ---');
  lines.push(`version: ${input.appVersion}`, `locale: ${input.locale}`, `provider: ${input.provider}`, `browser: ${input.userAgent}`);

  if (input.includeDiagram && input.graph) {
    let json: string;
    try {
      json = JSON.stringify(stripForEdit(input.graph));
    } catch {
      const copy = structuredClone(input.graph);
      dropOpaque(copy);
      json = JSON.stringify(copy);
    }
    lines.push('', '--- Diagram ---');
    lines.push(json.length > MAX_GRAPH ? `${json.slice(0, MAX_GRAPH)}\n(truncated)` : json);
  }

  return redact(lines.join('\n'));
}
