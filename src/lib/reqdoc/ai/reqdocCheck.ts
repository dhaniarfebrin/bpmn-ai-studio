import { z } from 'zod';
import { scrubInternal } from '../../disclosure';
import { extractJson } from '../../richGraphParse';
import type { DocItem, SectionId } from '../model';
import {
  ALWAYS_CONFIRM,
  DEFAULT_ITEM_CAP,
  ITEM_REFS_CAP,
  ITEM_TEXT_CAP,
  SECTION_ITEM_CAP,
} from './reqdocSkill';

/**
 * Verification of the model's narrative, by code and without a model. The reply must match the
 * schema; then every item is cleaned and checked against the input it was written from:
 * - a section id that is not one of the sections asked for is dropped (the model never writes into
 *   a derived section);
 * - a ref that is not an id of the input is dropped; an item left with no ref cannot restate a fact,
 *   so it is to confirm;
 * - a number in the text that is not in the input becomes `[?]` and the item is to confirm;
 * - internal terms and section tags are scrubbed, text and item counts are capped.
 * Proposals (goals, metrics, assumptions, overall, non-functional questions) are always to confirm.
 * Each fallback leaves a diagnostic with a stable code.
 */

export type AiDiagnosticCode =
  | 'reqdoc-schema-retry'
  | 'reqdoc-schema-failed'
  | 'reqdoc-confirm-forced'
  | 'reqdoc-number-guarded'
  | 'reqdoc-ref-dropped'
  | 'reqdoc-section-dropped'
  | 'reqdoc-text-scrubbed'
  | 'reqdoc-capped';

export interface AiDiagnostic {
  code: AiDiagnosticCode;
  section?: SectionId;
  detail?: string;
}

/** One section the model wrote, as items ready to apply. */
export interface AiSection {
  id: SectionId;
  items: DocItem[];
}

const ItemSchema = z.object({
  text: z.string(),
  refs: z.array(z.string()).optional(),
  confirm: z.boolean().optional(),
});

export const NarrativeReply = z.object({
  sections: z.array(z.object({ id: z.string(), items: z.array(ItemSchema) })),
});
export type NarrativeReply = z.infer<typeof NarrativeReply>;

export type ParsedReply = { ok: true; reply: NarrativeReply } | { ok: false; why: string };

/** Reads the reply text: JSON, then the schema. `why` names what failed, for the retry hint. */
export function parseNarrativeReply(text: string): ParsedReply {
  let raw: unknown;
  try {
    raw = JSON.parse(extractJson(text));
  } catch {
    return { ok: false, why: 'the reply was not valid JSON' };
  }
  const parsed = NarrativeReply.safeParse(raw);
  if (parsed.success) return { ok: true, reply: parsed.data };
  const issues = [
    ...new Set(parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)),
  ].slice(0, 5);
  return { ok: false, why: `the JSON does not match the schema (${issues.join('; ')})` };
}

export interface CheckContext {
  /** Sections the model was asked to write. */
  requested: readonly SectionId[];
  /** Ids the model may name in `refs`. */
  refs: ReadonlySet<string>;
  /** The payload without ref markers; the numbers the model may repeat come from here. */
  facts: string;
  /** Names the user wrote; the scrub leaves them as written. */
  keep: readonly string[];
}

const NUMBER = /\d+(?:[.,]\d+)*/g;
const norm = (token: string) => token.replace(/^0+(?=\d)/, '');

/** Every number of a text, as written and without leading zeros. */
export function numbersIn(text: string): Set<string> {
  const out = new Set<string>();
  for (const token of text.match(NUMBER) ?? []) {
    out.add(token);
    out.add(norm(token));
  }
  return out;
}

/**
 * `text` with each number that the input does not contain replaced by `[?]`. `guarded` lists the
 * numbers that were replaced. A number written in words is not found (the safe side is a miss that
 * the model prompt already forbids).
 */
export function guardNumbers(
  text: string,
  known: ReadonlySet<string>
): { text: string; guarded: string[] } {
  const guarded: string[] = [];
  const out = text.replace(NUMBER, (token) => {
    if (known.has(token) || known.has(norm(token))) return token;
    guarded.push(token);
    return '[?]';
  });
  return { text: out, guarded };
}

// Tags of the narrative payload; a model that echoes one must not show it to the user.
const TAGS =
  /\[\s*(?:DOCUMENT|PROCESS|GOAL|ORIGINAL REQUEST|STATS|ACTORS|STEPS(?: in flow order)?|DECISION POINTS|FORMS|DECISIONS)\s*\]/gi;
const REF_MARK = /\bref=\S+/g;

function tidy(text: string, keep: readonly string[]): { text: string; scrubbed: string[] } {
  const scrub = scrubInternal(text, keep);
  const hits = [...scrub.hits];
  let out = scrub.text;
  const stripped = out.replace(TAGS, '').replace(REF_MARK, '');
  if (stripped !== out) hits.push('payload tag');
  out = stripped
    .replace(/\s+/g, ' ')
    .replace(/^[-*#>\s]+/, '')
    .trim();
  return { text: out, scrubbed: hits };
}

function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * Cleans and verifies the model's sections. Returns the sections that kept at least one item, in the
 * order they were asked for, and what had to be changed.
 */
export function checkNarrative(
  reply: NarrativeReply,
  ctx: CheckContext
): { sections: AiSection[]; diagnostics: AiDiagnostic[] } {
  const diagnostics: AiDiagnostic[] = [];
  const known = numbersIn(ctx.facts);
  const asked = new Set<SectionId>(ctx.requested);
  const byId = new Map<SectionId, DocItem[]>();

  for (const section of reply.sections) {
    const id = section.id as SectionId;
    if (!asked.has(id)) {
      diagnostics.push({ code: 'reqdoc-section-dropped', detail: oneToken(section.id) });
      continue;
    }
    const items = byId.get(id) ?? [];
    const seen = new Set(items.map((i) => i.text.toLowerCase()));
    const cap = SECTION_ITEM_CAP[id] ?? DEFAULT_ITEM_CAP;

    for (const raw of section.items) {
      if (items.length >= cap) {
        diagnostics.push({ code: 'reqdoc-capped', section: id, detail: `${cap} items` });
        break;
      }
      const cleaned = tidy(raw.text, ctx.keep);
      if (!cleaned.text) continue;
      if (cleaned.scrubbed.length > 0)
        diagnostics.push({
          code: 'reqdoc-text-scrubbed',
          section: id,
          detail: cleaned.scrubbed.slice(0, 5).join(', '),
        });

      const guard = guardNumbers(cleaned.text, known);
      if (guard.guarded.length > 0)
        diagnostics.push({
          code: 'reqdoc-number-guarded',
          section: id,
          detail: guard.guarded.slice(0, 5).join(', '),
        });
      const text = clip(guard.text, ITEM_TEXT_CAP);
      const key = text.toLowerCase();
      if (seen.has(key)) continue;

      const given = [...new Set(raw.refs ?? [])];
      const refs = given.filter((r) => ctx.refs.has(r));
      if (refs.length < given.length)
        diagnostics.push({
          code: 'reqdoc-ref-dropped',
          section: id,
          detail: `${given.length - refs.length}`,
        });

      // Only a text that restates a fact and names where the fact is may stand as settled.
      const said = raw.confirm !== false;
      const reason = ALWAYS_CONFIRM.has(id)
        ? 'proposal section'
        : guard.guarded.length > 0 || text.includes('[?]')
          ? 'number not in the input'
          : refs.length === 0
            ? 'no valid ref'
            : undefined;
      if (!said && reason !== undefined)
        diagnostics.push({ code: 'reqdoc-confirm-forced', section: id, detail: reason });
      seen.add(key);
      items.push({
        text,
        refs: refs.slice(0, ITEM_REFS_CAP),
        status: said || reason !== undefined ? 'confirm' : 'ok',
        origin: 'ai',
      });
    }
    byId.set(id, items);
  }

  const sections = ctx.requested.flatMap((id) => {
    const items = byId.get(id);
    return items && items.length > 0 ? [{ id, items }] : [];
  });
  return { sections, diagnostics };
}

const oneToken = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 40);
