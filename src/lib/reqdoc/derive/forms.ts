import { fnv1a } from '../../hash';
import { buildFormContext, staleTaskIds, type FormContext } from '../../forms/formContext';
import {
  variableTypeOf,
  type Cond,
  type Field,
  type FieldKind,
  type FormSpec,
} from '../../forms/formSpec';
import type { RichGraph } from '../../richGraphSchema';
import { assignIds, emptyRegistry, type IdRegistry } from '../ids';
import type { DocItem, DocLang } from '../model';
import { fill } from '../templates/text';
import { FORMS_TEXT, type FormsTextKey } from './forms.text';

/**
 * Forms sections of the requirements document, built by code from the stored forms and the diagram:
 * the data dictionary (DATA ids, one per variable key), the screens (UI ids, one per User Task with
 * a form) and the stale-form questions (Q ids). Everything is read from the forms; nothing is
 * guessed. A fact the forms do not settle (no step collects a value, a display field without a
 * source step, steps that disagree on a type) is marked `confirm`.
 */

export interface FormsDeriveInput {
  graph: RichGraph;
  /** Stored forms of the open diagram, by User Task id. */
  forms: Readonly<Record<string, FormSpec>>;
  lang: DocLang;
  /** The id registry so far; the result carries the updated one. */
  registry?: IdRegistry;
}

/** One field of a screen, every cell already in the document language. */
export interface ScreenRow {
  key: string;
  label: string;
  type: string;
  required: string;
  validation: string;
  showWhen: string;
  /** Options of a choice field, or the source step of a display field. */
  note: string;
  status: DocItem['status'];
}

/** A screen as a table, for renderers that can draw one; `items` carries the same facts as text. */
export interface ScreenTable {
  reqId: string;
  taskId: string;
  title: string;
  taskName: string;
  lane?: string;
  rows: ScreenRow[];
}

export interface FormsDerived {
  data: { items: DocItem[]; hash: string };
  screens: { items: DocItem[]; tables: ScreenTable[]; hash: string };
  questions: { items: DocItem[]; hash: string };
  registry: IdRegistry;
}

type Tr = (key: FormsTextKey, vars?: Record<string, string | number>) => string;

const NOT_A_ROW = new Set<FieldKind>(['section', 'divider', 'info']);

const hashOf = (slice: unknown) => fnv1a(JSON.stringify(slice));
const optionLabels = (f: Field) => (f.options ?? []).map((o) => o.label.trim() || o.value);
const labelOf = (f: Field) => f.label.trim() || f.key;

/** `today`, `today+7`, `today-3` or an ISO date, in words. */
function whenWords(bound: string, tr: Tr): string {
  const m = /^today(?:([+-])(\d+))?$/.exec(bound);
  if (!m) return bound;
  if (!m[1]) return tr('when.today');
  const n = Number(m[2]);
  if (n === 0) return tr('when.today');
  if (m[1] === '+') return n === 1 ? tr('when.tomorrow') : tr('when.after', { n });
  return n === 1 ? tr('when.yesterday') : tr('when.before', { n });
}

/** The validation of a field in words, in a fixed order. */
function validationOf(f: Field, tr: Tr): string[] {
  const r = f.rules ?? {};
  const out: string[] = [];
  if (f.format) out.push(tr(`format.${f.format}`));
  if (r.preset) out.push(tr(`preset.${r.preset}`));
  if (r.minLength !== undefined) out.push(tr('rule.minLength', { n: r.minLength }));
  if (r.maxLength !== undefined) out.push(tr('rule.maxLength', { n: r.maxLength }));
  if (r.pattern !== undefined) {
    const message = r.patternMessage?.trim();
    out.push(message ? tr('rule.patternMessage', { message }) : tr('rule.pattern'));
  }
  if (r.min !== undefined) out.push(tr('rule.min', { n: r.min }));
  if (r.max !== undefined) out.push(tr('rule.max', { n: r.max }));
  if (r.decimals !== undefined) out.push(tr('rule.decimals', { n: r.decimals }));
  if (r.step !== undefined) out.push(tr('rule.step', { n: r.step }));
  if (r.dateMin !== undefined) out.push(tr('rule.dateFrom', { when: whenWords(r.dateMin, tr) }));
  if (r.dateMax !== undefined) out.push(tr('rule.dateTo', { when: whenWords(r.dateMax, tr) }));
  if (r.disallowPast) out.push(tr('rule.disallowPast'));
  if (r.accept?.length) out.push(tr('rule.accept', { list: r.accept.join(', ') }));
  if (r.maxSizeMb !== undefined) out.push(tr('rule.maxSizeMb', { n: r.maxSizeMb }));
  if (r.multiple) out.push(tr('rule.multiple'));
  if (f.kind === 'currency' && f.currency) out.push(tr('rule.currency', { code: f.currency }));
  return out;
}

/** The `showIf` of a field in words, naming the other field by its label. */
function showWhenOf(f: Field, fields: readonly Field[], tr: Tr): string {
  const c: Cond | undefined = f.showIf;
  if (!c) return '';
  const target = fields.find((x) => x.key === c.field);
  const one = (v: string | number | boolean): string => {
    if (typeof v === 'boolean') return tr(v ? 'word.yes' : 'word.no');
    if (typeof v === 'number') return String(v);
    const option = target?.options?.find((o) => o.value === v);
    return `"${option ? option.label.trim() || option.value : v}"`;
  };
  const value =
    c.value === undefined
      ? ''
      : Array.isArray(c.value)
        ? c.value.map(one).join(', ')
        : one(c.value);
  return tr('cond.shownWhen', {
    field: `"${target ? labelOf(target) : c.field}"`,
    cond: tr(`cond.${c.op}`, { value }),
  });
}

function needOf(f: Field, tr: Tr): string {
  const need = tr(f.required ? 'word.required' : 'word.optional');
  return f.readOnly ? `${need}, ${tr('word.readOnly')}` : need;
}

interface Variable {
  key: string;
  label: string;
  collectors: { taskId: string; field: Field }[];
  shown: { taskId: string; sourceTaskId?: string }[];
}

export function deriveForms(input: FormsDeriveInput): FormsDerived {
  const { graph, forms, lang } = input;
  const dict = FORMS_TEXT[lang];
  const tr: Tr = (key, vars) => fill(dict[key], vars);
  const ctx: FormContext = buildFormContext(graph, { lang });
  const stepName = (taskId: string) => ctx.byId.get(taskId)?.name.trim() || tr('word.unnamedStep');
  /** A step that exists in this diagram; a source id that points elsewhere reads as not set. */
  const knownStep = (taskId: string | undefined): taskId is string =>
    taskId !== undefined && ctx.byId.has(taskId);

  const formTasks = ctx.taskIds.filter((id) => forms[id]);
  const inputSlice = formTasks.map((id) => {
    const form = forms[id];
    return [
      id,
      stepName(id),
      ctx.byId.get(id)?.lane ?? '',
      form.title ?? '',
      form.description ?? '',
      form.fields,
    ];
  });
  const sliceHash = hashOf(inputSlice);
  let registry = input.registry ?? emptyRegistry();

  // Data dictionary: variables in the order a step first collects or shows them.
  const vars = new Map<string, Variable>();
  const variable = (f: Field): Variable => {
    let v = vars.get(f.key);
    if (!v) vars.set(f.key, (v = { key: f.key, label: labelOf(f), collectors: [], shown: [] }));
    return v;
  };
  for (const taskId of formTasks)
    for (const f of forms[taskId].fields) {
      if (f.kind === 'display') variable(f).shown.push({ taskId, sourceTaskId: f.sourceTaskId });
      else if (variableTypeOf(f.kind) !== null) variable(f).collectors.push({ taskId, field: f });
    }

  const dataIds = assignIds(registry, 'DATA', [...vars.keys()]);
  registry = dataIds.registry;
  const dataItems: DocItem[] = [...vars.values()].map((v) => {
    const first = v.collectors[0]?.field;
    const types = [...new Set(v.collectors.map((c) => variableTypeOf(c.field.kind)!))];
    let status: DocItem['status'] = 'ok';
    const parts: string[] = [];

    const requiredCount = v.collectors.filter((c) => c.field.required).length;
    const need = !first
      ? ''
      : `, ${tr(
          requiredCount === v.collectors.length
            ? 'word.required'
            : requiredCount === 0
              ? 'word.optional'
              : 'word.requiredSome'
        )}`;
    parts.push(
      tr('data.head', {
        label: v.label,
        key: v.key,
        type: types.length ? tr(`vartype.${types[0]}`) : tr('vartype.unknown'),
        need,
      })
    );
    if (v.collectors.length)
      parts.push(
        tr('data.collected', { steps: v.collectors.map((c) => stepName(c.taskId)).join(', ') })
      );
    else {
      parts.push(tr('data.noCollector'));
      status = 'confirm';
    }
    if (types.length > 1) {
      parts.push(
        tr('data.typeConflict', { types: types.map((t) => tr(`vartype.${t}`)).join(', ') })
      );
      status = 'confirm';
    }
    if (first) {
      const options = optionLabels(first);
      if (options.length) parts.push(tr('data.options', { list: options.join(', ') }));
      const rules = validationOf(first, tr);
      if (rules.length) parts.push(tr('data.validation', { list: rules.join('; ') }));
    }
    if (v.shown.length) {
      const steps = v.shown.map((s) => {
        if (knownStep(s.sourceTaskId))
          return tr('data.shownFrom', {
            step: stepName(s.taskId),
            source: stepName(s.sourceTaskId),
          });
        status = 'confirm';
        return tr('data.shownNoSource', { step: stepName(s.taskId) });
      });
      parts.push(tr('data.shown', { steps: steps.join(', ') }));
    }
    return {
      reqId: dataIds.ids.get(v.key),
      text: parts.join(' '),
      refs: [
        v.key,
        ...new Set([...v.collectors.map((c) => c.taskId), ...v.shown.map((s) => s.taskId)]),
      ],
      status,
      origin: 'derived',
    };
  });

  // Screens: one per User Task with a form, fields in form order.
  const uiIds = assignIds(registry, 'UI', formTasks);
  registry = uiIds.registry;
  const screenItems: DocItem[] = [];
  const tables: ScreenTable[] = [];
  for (const taskId of formTasks) {
    const form = forms[taskId];
    const task = ctx.byId.get(taskId)!;
    const taskName = stepName(taskId);
    const title = form.title?.trim() || taskName;
    const reqId = uiIds.ids.get(taskId)!;
    const lane = task.lane?.trim() || undefined;
    screenItems.push({
      reqId,
      text: lane
        ? tr('screen.head', { title, step: taskName, lane })
        : tr('screen.headNoLane', { title, step: taskName }),
      refs: [taskId],
      status: 'ok',
      origin: 'derived',
    });
    const about = form.description?.trim();
    if (about)
      screenItems.push({
        text: tr('screen.about', { text: about }),
        refs: [taskId],
        status: 'ok',
        origin: 'derived',
      });

    const rows: ScreenRow[] = [];
    for (const f of form.fields) {
      if (NOT_A_ROW.has(f.kind)) continue;
      const showWhen = showWhenOf(f, form.fields, tr);
      if (f.kind === 'display') {
        const known = knownStep(f.sourceTaskId);
        rows.push({
          key: f.key,
          label: labelOf(f),
          type: tr('kind.display'),
          required: '',
          validation: '',
          showWhen,
          note: known
            ? tr('screen.fromStep', { step: stepName(f.sourceTaskId!) })
            : tr('screen.fromStepUnknown'),
          status: known ? 'ok' : 'confirm',
        });
        continue;
      }
      const options = optionLabels(f);
      const choice = f.kind === 'select' || f.kind === 'radio' || f.kind === 'checklist';
      rows.push({
        key: f.key,
        label: labelOf(f),
        type: tr(`kind.${f.kind}` as FormsTextKey),
        required: needOf(f, tr),
        validation: validationOf(f, tr).join('; '),
        showWhen,
        note: !choice
          ? ''
          : options.length
            ? tr('screen.optionsList', { list: options.join(', ') })
            : tr('screen.optionsMissing'),
        status: choice && !options.length ? 'confirm' : 'ok',
      });
    }
    tables.push({ reqId, taskId, title, taskName, lane, rows });

    if (rows.length === 0)
      screenItems.push({
        text: tr('screen.empty'),
        refs: [taskId],
        status: 'confirm',
        origin: 'derived',
      });
    for (const row of rows) {
      const text = row.required
        ? tr('screen.row', {
            label: row.label,
            kind: row.type,
            need: row.required,
            extras: [row.validation, row.note, row.showWhen]
              .filter(Boolean)
              .map((p) => `; ${p}`)
              .join(''),
          })
        : tr('screen.rowDisplay', {
            label: row.label,
            kind: row.type,
            source: [row.note, row.showWhen].filter(Boolean).join('; '),
          });
      screenItems.push({ text, refs: [taskId, row.key], status: row.status, origin: 'derived' });
    }
  }

  // Stale-form questions.
  const stale = staleTaskIds(ctx, forms);
  const questionIds = assignIds(
    registry,
    'Q',
    stale.map((id) => `form-stale:${id}`)
  );
  registry = questionIds.registry;
  const questionItems: DocItem[] = stale.map((taskId) => ({
    reqId: questionIds.ids.get(`form-stale:${taskId}`),
    text: tr('question.staleForm', { step: stepName(taskId) }),
    refs: [taskId],
    status: 'confirm',
    origin: 'derived',
  }));

  return {
    data: { items: dataItems, hash: sliceHash },
    screens: { items: screenItems, tables, hash: sliceHash },
    questions: {
      items: questionItems,
      hash: hashOf(
        stale.map((id) => [id, stepName(id), forms[id].meta.contextHash, ctx.hashes[id]])
      ),
    },
    registry,
  };
}
