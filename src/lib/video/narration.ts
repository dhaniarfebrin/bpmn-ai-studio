import { z } from 'zod';
import { extractJson } from '../richGraphParse';
import type { Scenario, Scene } from './types';

/**
 * The optional AI narration of a video: the model rewrites the data captions of one scenario into short spoken-style
 * sentences. It gets only the facts the scenes already show and answers with JSON `{sceneId: text}`; a scene it
 * skips or gets wrong keeps its data caption, so the video never depends on the model.
 */

export const NARRATION_SYSTEM_PROMPT = [
  'You write the captions of a short walkthrough video of a business process.',
  'You get a JSON list of scenes. Each has an id, a kind, a title, a role (who does it) and facts.',
  'Write one or two short, plain sentences per scene, in the requested language, as a person would say it aloud.',
  'Use only the facts given: never invent names, numbers, systems or steps. Keep names exactly as written.',
  'Reply with ONLY a raw JSON object that maps each scene id to its sentence, for example {"main:s1":"..."}.',
  'No fences, no prose, no scene that was not listed.',
].join(' ');

const MAX_SENTENCE = 240;
const Reply = z.record(z.string(), z.string());

export interface NarrationPayload {
  text: string;
  /** Scene ids the model may answer for. */
  ids: ReadonlySet<string>;
}

const factsOf = (s: Scene): string[] =>
  [
    s.subtitle ?? '',
    s.reasonText ?? '',
    ...s.chips.map((c) => `${c.k}: ${c.v}`),
    ...s.msgOut.map((m) => `${m.name} -> ${m.peer}`),
    ...s.msgIn.map((m) => `${m.name} <- ${m.peer}`),
    ...(s.formFields ?? []).map((f) => `${f.label}${f.value ? ` = ${f.value}` : ''}`),
    ...(s.branches ?? []).map(
      (b) => `branch ${b.label || b.targetName}${b.flowId === s.chosen ? ' (taken)' : ''}`
    ),
    ...(s.tracks ?? []).map((t) => `${t.laneName}: ${t.names.join(', ')}`),
    ...(s.rule
      ? [
          ...s.rule.inputs.map((i) => `${i.label} = ${i.sample}`),
          ...s.rule.outputs.map((o) => `${o.label} -> ${o.value}`),
        ]
      : []),
    ...(s.req?.section?.items ?? []).map((i) =>
      `${i.id ?? ''} ${i.text}${i.confirm ? ' (to confirm)' : ''}`.trim()
    ),
    ...(s.req && !s.req.section ? s.req.counts.map((c) => `${c.kind}: ${c.n}`) : []),
    s.outcomeText ?? '',
  ].filter(Boolean);

/** The user message for one scenario: its scenes with the data captions as a starting point. */
export function narrationPayload(
  scenario: Scenario,
  lang: string,
  laneName: (id?: string) => string
): NarrationPayload {
  const scenes = scenario.scenes.map((s) => ({
    id: s.id,
    kind: s.kind,
    title: s.title,
    role: laneName(s.laneId),
    facts: factsOf(s),
    draft: s.caption,
  }));
  return {
    text: `Language: ${lang}\nScenario: ${scenario.question ?? scenario.title}\nScenes:\n${JSON.stringify(scenes)}`,
    ids: new Set(scenes.map((s) => s.id)),
  };
}

/** Reads the reply: only the scene ids that were asked for and non-empty text survive. `null` when it is not usable. */
export function parseNarration(
  text: string,
  ids: ReadonlySet<string>
): Record<string, string> | null {
  let raw: unknown;
  try {
    raw = JSON.parse(extractJson(text));
  } catch {
    return null;
  }
  const parsed = Reply.safeParse(raw);
  if (!parsed.success) return null;
  const out: Record<string, string> = {};
  for (const [id, sentence] of Object.entries(parsed.data)) {
    const clean = sentence.replace(/\s+/g, ' ').trim();
    if (ids.has(id) && clean)
      out[id] = clean.length > MAX_SENTENCE ? `${clean.slice(0, MAX_SENTENCE - 1)}…` : clean;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** A copy of the scenario whose captions are the narration where the model gave one. */
export function withNarration(scenario: Scenario, narration: Record<string, string>): Scenario {
  return {
    ...scenario,
    scenes: scenario.scenes.map((s) => (narration[s.id] ? { ...s, caption: narration[s.id] } : s)),
  };
}
