import { recordDiagnostic } from '../diagnostics';
import { oneLine } from '../forms/formContext';
import { collectStream, retryTurns } from '../llmTransport';
import type { UIMessage } from '../providers';
import { servedBy } from '../servedBy';
import { newStudioMessageId } from '../studio/messageId';
import { narrationPayload, NARRATION_SYSTEM_PROMPT, parseNarration } from './narration';
import type { Scenario } from './types';

const RETRY_HINT =
  'Your last response was not usable. Output ONLY the raw JSON object that maps scene ids to sentences - no fences, no prose.';

export interface NarrateRequest {
  lang: string;
  laneName: (id?: string) => string;
  /** Model id; the provider's default when absent. */
  model?: string;
  signal?: AbortSignal;
}

/**
 * One JSON-mode call for one scenario (never tool calling). Returns the sentences per scene id; `{}` when the
 * model gave nothing usable after one retry, so every scene keeps its data caption. Provider errors are thrown.
 */
export async function narrateScenario(
  scenario: Scenario,
  request: NarrateRequest
): Promise<Record<string, string>> {
  const payload = narrationPayload(scenario, request.lang, request.laneName);
  const messages: UIMessage[] = [{ role: 'user', content: payload.text }];
  // One id per narration line, shared by its retry.
  const studioMessageId = newStudioMessageId();
  const first = await collectStream(messages, NARRATION_SYSTEM_PROMPT, request.model, {
    signal: request.signal,
    studioMessageId,
    json: true,
  });
  const read = first.finishReason === 'length' ? null : parseNarration(first.text, payload.ids);
  if (read) return read;
  if (request.signal?.aborted) throw new Error('Request aborted.');

  recordDiagnostic('warn', 'Video narration retry', servedBy(request.model));
  const second = await collectStream(
    [...messages, ...retryTurns(first.text, RETRY_HINT)],
    NARRATION_SYSTEM_PROMPT,
    request.model,
    { signal: request.signal, studioMessageId, json: true }
  );
  const retried =
    second.finishReason === 'length' ? null : parseNarration(second.text, payload.ids);
  if (!retried)
    recordDiagnostic('warn', 'Video narration failed', oneLine(servedBy(request.model), 200));
  return retried ?? {};
}
