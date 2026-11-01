import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { streamText } from 'ai';
import { getDiagnostics, subscribeDiagnostics } from '@/lib/diagnostics';
import type { RunHealth } from './precision';

// Shared by the live suites: collision-free result names, raw replies for replay, and per-run health counts.
// Nothing here reads or writes the API key.

export interface Reply {
  /** The call asked for the provider's JSON mode. */
  json: boolean;
  finishReason?: string;
  /** What the provider streamed as text, before any parsing. */
  text: string;
}

type StreamText = typeof streamText;

/** Wraps `ai`'s streamText so each call's raw text and finish reason land in `replies`; the call itself is unchanged. */
export function tapStreamText(real: StreamText, replies: Reply[]): StreamText {
  return ((...args: Parameters<StreamText>) => {
    const result = real(...args);
    const reply: Reply = { json: Boolean((args[0] as { output?: unknown }).output), text: '' };
    replies.push(reply);
    return new Proxy(result, {
      get(target, prop) {
        if (prop === 'fullStream') {
          const source = target.fullStream;
          return (async function* () {
            for await (const part of source) {
              if (part.type === 'text-delta') reply.text += part.text;
              if (part.type === 'finish') reply.finishReason = part.finishReason;
              yield part;
            }
          })();
        }
        const value: unknown = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  }) as StreamText;
}

const safe = (text: string) => text.replace(/[^\w.-]+/g, '-');
const pad = (n: number) => String(n).padStart(2, '0');

// One stamp per process: the .md and .jsonl of a suite share a name, and a rerun never lands on an earlier file.
const started = new Date();
const STAMP = `${started.toISOString().slice(0, 10)}-${pad(started.getHours())}${pad(started.getMinutes())}${pad(started.getSeconds())}`;
const TAG = process.env.LIVE_EVAL_TAG ? safe(process.env.LIVE_EVAL_TAG) : '';

export const runTag = TAG;
export const runDate = started.toISOString().slice(0, 10);

/** `eval/results/<date>-<time>-<model>[-<tag>]<suffix>`, without an extension. */
export function resultBase(model: string, suffix: string): string {
  const dir = path.join(import.meta.dirname, 'results');
  mkdirSync(dir, { recursive: true });
  return path.join(dir, `${STAMP}-${safe(model)}${TAG ? `-${TAG}` : ''}${suffix}`);
}

export function writeReport(base: string, text: string): string {
  writeFileSync(`${base}.md`, text);
  return `${base}.md`;
}

/** Appends one line to the suite's raw-reply log. */
export function appendRaw(base: string, line: unknown): void {
  appendFileSync(`${base}.jsonl`, `${JSON.stringify(line)}\n`);
}

/** Counts the retry and fallback diagnostics a suite triggers; `stop` ends the count. */
export function watchHealth() {
  const counts = { jsonUnsupported: 0, schemaRetries: 0, truncationRetries: 0 };
  const stop = subscribeDiagnostics(() => {
    const entry = getDiagnostics().at(-1);
    if (entry?.message === 'JSON mode unsupported') counts.jsonUnsupported++;
    if (entry?.message === 'Schema retry' || entry?.message === 'Form schema retry')
      counts.schemaRetries++;
    if (entry?.message === 'Truncation retry' || entry?.message === 'Form truncation split')
      counts.truncationRetries++;
  });
  return { counts, stop };
}

export function healthOf(
  counts: ReturnType<typeof watchHealth>['counts'],
  replies: Reply[]
): RunHealth {
  return {
    ...counts,
    finishLength: replies.filter((reply) => reply.finishReason === 'length').length,
    calls: replies.length,
  };
}
