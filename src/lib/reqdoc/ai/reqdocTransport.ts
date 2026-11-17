import { recordDiagnostic } from '../../diagnostics';
import { oneLine } from '../../forms/formContext';
import { collectStream, retryTurns } from '../../llmTransport';
import type { UIMessage } from '../../providers';
import { servedBy } from '../../servedBy';
import { newStudioMessageId } from '../../studio/messageId';
import { digestHash, type ReqDocInput } from '../digest';
import type { DocLang, DocTemplate, SectionId } from '../model';
import {
  checkNarrative,
  parseNarrativeReply,
  type AiDiagnostic,
  type AiSection,
  type ParsedReply,
} from './reqdocCheck';
import { buildNarrativePayload, REQDOC_SYSTEM_PROMPT, type NarrativePayload } from './reqdocSkill';

/**
 * The AI narrative call: one JSON-mode request per document (or per section for a regenerate),
 * never tool calling. Nothing here touches storage or the document: the result is a proposal the
 * workspace shows with Apply and Discard. The reply is verified by `checkNarrative`; one retry is
 * made when it is unusable, and a section the model did not deliver is listed in `failed`.
 */

export interface NarrativeRequest {
  template: DocTemplate;
  lang: DocLang;
  /** Sections to write (all the template's narrative sections by default). One entry is a regenerate. */
  sections?: readonly SectionId[];
  signal?: AbortSignal;
  /** Model id; the provider's default when absent. */
  model?: string;
  /** Called with the characters received so far, for a progress hint. */
  onProgress?: (chars: number) => void;
}

export interface NarrativeResult {
  /** Verified sections with at least one item, in the order they were asked for. */
  sections: AiSection[];
  /** Sections asked for that came back empty or not at all. */
  failed: SectionId[];
  diagnostics: AiDiagnostic[];
  /** `digestHash` of the input the text was written for; the workspace stores it as the base hash. */
  digest: string;
  /** Provider and model that served the call. */
  model: string;
}

const ABORT_MESSAGE = 'Request aborted.';

const RETRY_HINT =
  'Your last response was not usable. Output ONLY the raw JSON object {"sections":[...]} - no fences, no prose.';
const TRUNCATION_HINT =
  'Your previous output was cut off by the output limit. Return the complete JSON object again, shorter: fewer items, short sentences, no section you can skip.';

/** One reply read and checked; `usable` when at least one section kept an item. */
function read(
  text: string,
  truncated: boolean,
  payload: NarrativePayload
): { usable: boolean; why: string; sections: AiSection[]; diagnostics: AiDiagnostic[] } {
  if (truncated) return { usable: false, why: TRUNCATION_HINT, sections: [], diagnostics: [] };
  const parsed: ParsedReply = parseNarrativeReply(text);
  if (!parsed.ok)
    return {
      usable: false,
      why: `${RETRY_HINT} Problem: ${oneLine(parsed.why, 300)}`,
      sections: [],
      diagnostics: [],
    };
  const checked = checkNarrative(parsed.reply, {
    requested: payload.sections,
    refs: payload.refs,
    facts: payload.facts,
    keep: payload.keep,
  });
  return {
    usable: checked.sections.length > 0,
    why: `${RETRY_HINT} Problem: no item was usable; write at least one item for a section you were asked for.`,
    ...checked,
  };
}

/** Writes the AI sections of the requirements document, or one of them again. */
export async function generateNarrative(
  input: ReqDocInput,
  request: NarrativeRequest
): Promise<NarrativeResult> {
  const payload = buildNarrativePayload(input, request);
  const served = servedBy(request.model);
  const digest = digestHash(input);
  if (payload.sections.length === 0)
    return { sections: [], failed: [], diagnostics: [], digest, model: served };
  if (request.signal?.aborted) throw new Error(ABORT_MESSAGE);

  const diagnostics: AiDiagnostic[] = [];
  const messages: UIMessage[] = [{ role: 'user', content: payload.text }];
  // One id per request, shared by its schema retry.
  const studioMessageId = newStudioMessageId();
  const first = await collectStream(messages, REQDOC_SYSTEM_PROMPT, request.model, {
    signal: request.signal,
    studioMessageId,
    json: true,
    onText: (text) => request.onProgress?.(text.length),
  });
  let outcome = read(first.text, first.finishReason === 'length', payload);

  if (!outcome.usable) {
    if (request.signal?.aborted) throw new Error(ABORT_MESSAGE);
    diagnostics.push({ code: 'reqdoc-schema-retry', detail: oneLine(outcome.why, 200) });
    recordDiagnostic('warn', 'ReqDoc schema retry', `${served}: ${oneLine(outcome.why, 200)}`);
    // Plain text, like the forms and graph retries: JSON mode just returned something unusable.
    const second = await collectStream(
      [...messages, ...retryTurns(first.text, outcome.why)],
      REQDOC_SYSTEM_PROMPT,
      request.model,
      { signal: request.signal, studioMessageId, onText: (text) => request.onProgress?.(text.length) }
    );
    const retried = read(second.text, second.finishReason === 'length', payload);
    if (retried.usable) outcome = retried;
    else {
      diagnostics.push({ code: 'reqdoc-schema-failed', detail: oneLine(retried.why, 200) });
      recordDiagnostic('warn', 'ReqDoc narrative failed', served);
      outcome = { ...retried, sections: [], diagnostics: [] };
    }
  }

  diagnostics.push(...outcome.diagnostics);
  const done = new Set(outcome.sections.map((s) => s.id));
  const failed = payload.sections.filter((id) => !done.has(id));

  const codes = new Map<string, number>();
  for (const d of diagnostics) codes.set(d.code, (codes.get(d.code) ?? 0) + 1);
  recordDiagnostic(
    diagnostics.some((d) => d.code === 'reqdoc-schema-failed') ? 'warn' : 'info',
    'ReqDoc narrative',
    `${served}: ${outcome.sections.length}/${payload.sections.length} sections${
      codes.size > 0 ? `; ${[...codes].map(([code, n]) => `${code} x${n}`).join(', ')}` : ''
    }`
  );

  return { sections: outcome.sections, failed, diagnostics, digest, model: served };
}
