import type { RichGraph } from '../../richGraphSchema';
import { parseReqId, type IdRegistry } from '../ids';
import type { DocItem, DocLang } from '../model';
import type { NfrValues, StepNotes } from '../reqdocRecord';
import { fill } from '../templates/text';
import { fieldsOf, type NoteField } from './noteFields';
import { NOTES_TEXT, type NotesTextKey } from './notes.text';
import { NFR_CHARACTERISTICS, QUESTION_TEXT } from './questions.text';
import type { SourcedItem } from './questions';

export { ALL_NOTE_FIELDS, NOTE_FIELDS, fieldsOf, type NoteField } from './noteFields';

/**
 * What the analyst says about a step, laid over the lines the derivers made. The derivers stay
 * untouched: this module runs after them and before the journey is grouped. A filled field turns the
 * matching "to confirm" line into a fact with the same requirement id, or adds one line to the card.
 * Pure; empty notes return the input as it came.
 */

const clean = (text: string | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

/**
 * The notes that still apply to `graph`: only elements that exist, only the fields their type takes,
 * only non-blank values. `orphans` lists the element ids that have notes but are gone from the diagram.
 */
export function notesOf(
  graph: RichGraph,
  notes: StepNotes | undefined
): { notes: StepNotes; orphans: string[] } {
  const byId = new Map(graph.elements.map((e) => [e.id, e]));
  const kept: StepNotes = {};
  const orphans: string[] = [];
  for (const [id, fields] of Object.entries(notes ?? {})) {
    const element = byId.get(id);
    if (!element) {
      if (Object.values(fields).some((v) => clean(v))) orphans.push(id);
      continue;
    }
    const own: Partial<Record<NoteField, string>> = {};
    for (const field of fieldsOf(element.type)) {
      const value = clean(fields[field]);
      if (value) own[field] = value;
    }
    if (Object.keys(own).length > 0) kept[id] = own;
  }
  return { notes: kept, orphans };
}

/** The input field a to-confirm integration line and an open question of a step are answered with. */
const SETTLES: Record<string, NoteField> = {
  'bpmn:ServiceTask': 'notes',
  'bpmn:SendTask': 'channel',
};

const QUESTION_PREFIX: Record<string, string> = {
  noSystem: 'bpmn:ServiceTask',
  noChannel: 'bpmn:SendTask',
};

export interface StepContent {
  functional: DocItem[];
  integrations: DocItem[];
  asked: SourcedItem[];
}

/** Puts `extra` right after the last item that is about `id`, else at the end. */
function insertAfter(list: DocItem[], id: string, extra: DocItem[]): DocItem[] {
  let at = -1;
  list.forEach((item, i) => {
    if (item.refs[0] === id) at = i;
  });
  const out = list.slice();
  out.splice(at < 0 ? out.length : at + 1, 0, ...extra);
  return out;
}

export function applyStepNotes(
  graph: RichGraph,
  lang: DocLang,
  rawNotes: StepNotes | undefined,
  content: StepContent,
  registry: IdRegistry
): StepContent & { answered: DocItem[] } {
  const { notes } = notesOf(graph, rawNotes);
  if (Object.keys(notes).length === 0) return { ...content, answered: [] };
  const words = NOTES_TEXT[lang];
  const line = (key: NotesTextKey, vars: Record<string, string>) => fill(words[key], vars);

  let { functional, integrations } = content;
  const answeredKeys = new Map<string, string>();
  for (const e of graph.elements) {
    const own = notes[e.id];
    if (!own) continue;
    const name = clean(e.name) || clean(e.label) || words['text.unnamed'];
    const settles = SETTLES[e.type];
    const extras: DocItem[] = [];
    for (const field of fieldsOf(e.type)) {
      const value = own[field];
      if (!value) continue;
      const text = line(`field.${field}` as NotesTextKey, { name, value });
      if (field === settles) {
        answeredKeys.set(`${e.type === 'bpmn:ServiceTask' ? 'noSystem' : 'noChannel'}:${e.id}`, value);
        const at = integrations.findIndex((i) => i.refs[0] === e.id && i.status === 'confirm');
        if (at >= 0) {
          integrations = integrations.map((item, i) =>
            i === at ? { ...item, text, status: 'ok', origin: 'user' } : item
          );
          continue;
        }
      }
      extras.push({ text, refs: [e.id], status: 'ok', origin: 'user' });
    }
    if (extras.length === 0) continue;
    if (e.type === 'bpmn:UserTask') functional = insertAfter(functional, e.id, extras);
    else integrations = insertAfter(integrations, e.id, extras);
  }

  const answered: DocItem[] = [];
  const asked = content.asked.filter((s) => {
    const value = answeredKeys.get(s.sourceKey);
    if (value === undefined) return true;
    const number = registry.issued[`Q:${s.sourceKey}`];
    const id = number ? `Q-${String(number).padStart(2, '0')}` : '';
    answered.push({
      text: id
        ? line('answered', { question: s.item.text, value, id })
        : line('answered.noId', { question: s.item.text, value }),
      refs: s.item.refs,
      status: 'ok',
      origin: 'user',
    });
    return false;
  });
  return { functional, integrations, asked, answered };
}

/** The checklist with the analyst's targets in place of the placeholders; ids and order unchanged. */
export function applyNfrValues(
  items: SourcedItem[],
  values: NfrValues | undefined,
  lang: DocLang
): SourcedItem[] {
  if (!values) return items;
  const words = NOTES_TEXT[lang];
  const names = QUESTION_TEXT[lang];
  return items.map((s) => {
    const value = clean(values[s.sourceKey]);
    const c = NFR_CHARACTERISTICS.find((x) => `nfr:${x}` === s.sourceKey);
    if (!value || !c) return s;
    const name = names[`nfr.${c}.name`];
    return {
      ...s,
      item: { ...s.item, text: fill(words['nfr.value'], { name, value }), status: 'ok', origin: 'user' },
    };
  });
}

export type FillTarget =
  | { kind: 'answer'; elementId: string; field: NoteField }
  | { kind: 'nfr'; key: string }
  | { kind: 'raci'; elementId: string; role?: 'a' | 'c' | 'i' };

/**
 * What an open question or a checklist item of the document can be filled with, found from its printed
 * id through the registry. Nothing is stored on the item, so a section hash does not change.
 */
export function fillTarget(registry: IdRegistry, reqId: string | undefined): FillTarget | null {
  const parsed = reqId ? parseReqId(reqId) : null;
  if (!parsed) return null;
  for (const [key, n] of Object.entries(registry.issued)) {
    if (n !== parsed.n || !key.startsWith(`${parsed.kind}:`)) continue;
    const source = key.slice(parsed.kind.length + 1);
    if (parsed.kind === 'NFR' && source.startsWith('nfr:')) return { kind: 'nfr', key: source };
    if (parsed.kind === 'RACI') return { kind: 'raci', elementId: source };
    if (parsed.kind === 'Q') {
      const [prefix, ...rest] = source.split(':');
      const type = QUESTION_PREFIX[prefix];
      const field = type ? SETTLES[type] : undefined;
      if (field) return { kind: 'answer', elementId: rest.join(':'), field };
    }
  }
  return null;
}
