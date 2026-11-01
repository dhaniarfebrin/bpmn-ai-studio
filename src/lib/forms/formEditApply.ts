import type { EditCond, FormEditOp } from './formEditOps';
import {
  addField,
  changeKind,
  moveField,
  removeField,
  updateField,
  updateForm,
  type FieldDraft,
  type FieldPatch,
  type OpResult,
} from './formOps';
import {
  FORM_LIMITS,
  createFormSpec,
  isChoiceKind,
  isValidKey,
  keyFromLabel,
  uniqueKey,
  type Cond,
  type Field,
  type FieldOption,
  type FormSpec,
} from './formSpec';

/**
 * Runs the ops of a model reply on the forms, headless and all or nothing: the first op that fails
 * ends the run and nothing is returned for any form. Aliases (`t1`, `f2`) are mapped back to task
 * and field ids here; the pure `formOps` do the changes. The result lists what changed, as a diff of
 * the specs, and which fields the user had edited by hand that were changed anyway.
 */

/** A User Task the request may change. `form` is missing when the task has none yet. */
export interface EditTarget {
  taskId: string;
  /** The task's name, as the user knows it. */
  task: string;
  lane?: string;
  form?: FormSpec;
}

export interface Aliases {
  /** alias -> task id */
  forms: ReadonlyMap<string, string>;
  /** task id -> alias */
  formOf: ReadonlyMap<string, string>;
  /** alias -> where the field lives */
  fields: ReadonlyMap<string, { taskId: string; id: string }>;
  /** `fieldKey(taskId, id)` -> alias */
  fieldOf: ReadonlyMap<string, string>;
}

export const fieldKey = (taskId: string, id: string) => `${taskId}\u0000${id}`;

/** Forms `t1..`, fields `f1..` across all forms, in the order of `targets`. Nothing from the diagram reaches the model. */
export function buildAliases(targets: readonly EditTarget[]): Aliases {
  const forms = new Map<string, string>();
  const formOf = new Map<string, string>();
  const fields = new Map<string, { taskId: string; id: string }>();
  const fieldOf = new Map<string, string>();
  let n = 0;
  targets.forEach((target, index) => {
    const alias = `t${index + 1}`;
    forms.set(alias, target.taskId);
    formOf.set(target.taskId, alias);
    for (const field of target.form?.fields ?? []) {
      const fieldAlias = `f${++n}`;
      fields.set(fieldAlias, { taskId: target.taskId, id: field.id });
      fieldOf.set(fieldKey(target.taskId, field.id), fieldAlias);
    }
  });
  return { forms, formOf, fields, fieldOf };
}

export type FormChangeKind = 'added' | 'updated' | 'removed' | 'moved' | 'form';

export interface FormChange {
  kind: FormChangeKind;
  taskId: string;
  /** Label of the field; none for a change of the form itself. */
  label?: string;
  /** Names of the props that changed (`updated` and `form`). */
  what: string[];
}

export interface ProtectedField {
  taskId: string;
  label: string;
}

export interface FormEditDiagnostic {
  code: 'keyFallback';
  text: string;
}

export type FormEditApplied =
  | {
      ok: true;
      /** Forms that changed, ready to store; a task without a form comes with its new one. */
      forms: FormSpec[];
      changes: FormChange[];
      /** Fields the user had written or edited by hand that an op changed or removed. */
      touchedProtected: ProtectedField[];
      /** Task ids that had no form and have one now. */
      newForms: string[];
      diagnostics: FormEditDiagnostic[];
    }
  | { ok: false; opIndex: number; text: string };

export interface ApplyOptions {
  newId?: () => string;
}

const ERROR_TEXT: Record<string, string> = {
  notFound: 'that field does not exist',
  keyInvalid: 'the key is not valid',
  keyTaken: 'the key is already used by another field of the form',
  invalidField: 'the field is not valid',
  invalidForm: 'the form is not valid',
  optionsRequired: 'a select, radio or checklist needs options',
  condSelf: 'a field cannot depend on itself',
  condRefMissing: 'the condition refers to a field that is not in the form',
  condCycle: 'the conditions would depend on each other in a circle',
  limit: 'the form has too many fields',
};

function failText(result: Extract<OpResult, { ok: false }>): string {
  return `${result.error}${result.detail ? ` ${result.detail}` : ''}: ${ERROR_TEXT[result.error] ?? 'the change does not apply'}`;
}

const isProtected = (field: Field) => field.origin === 'user' || field.edited === true;

const norm = (text: string) => text.trim().toLowerCase();

/** Options for labels: a label that is unchanged keeps its stored value, a new one gets a unique value made from it. */
export function optionsFor(
  labels: readonly string[],
  existing: readonly FieldOption[] = []
): FieldOption[] {
  const known = new Map(existing.map((option) => [norm(option.label), option.value]));
  const seen = new Set<string>();
  const unique = labels.filter((label) => {
    const key = norm(label);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const taken = new Set(unique.flatMap((label) => known.get(norm(label)) ?? []));
  return unique.map((label) => {
    const kept = known.get(norm(label));
    if (kept !== undefined) return { value: kept, label };
    const value = uniqueKey(keyFromLabel(label, 'option').slice(0, FORM_LIMITS.optionValue), taken);
    taken.add(value);
    return { value, label };
  });
}

function mapOne(ref: Field, value: string | number | boolean): string | number | boolean {
  if (ref.kind === 'boolean' && typeof value === 'string') {
    const word = norm(value);
    if (word === 'yes' || word === 'true' || word === 'ya') return true;
    if (word === 'no' || word === 'false' || word === 'tidak') return false;
    return value;
  }
  if (
    (ref.kind === 'number' || ref.kind === 'currency') &&
    typeof value === 'string' &&
    value.trim() !== '' &&
    Number.isFinite(Number(value))
  ) {
    return Number(value);
  }
  if (isChoiceKind(ref.kind) && typeof value === 'string' && ref.options) {
    const byLabel = ref.options.find((option) => norm(option.label) === norm(value));
    if (byLabel) return byLabel.value;
  }
  return value;
}

/** What the model writes for a condition value (a label, yes or no, a number) as the form stores it. */
function condValue(ref: Field, cond: EditCond): Cond['value'] {
  const { op, value } = cond;
  if (op === 'filled' || op === 'empty' || value === undefined) return undefined;
  if (Array.isArray(value)) return value.map((entry) => mapOne(ref, entry) as string | number);
  const one = mapOne(ref, value);
  return op === 'in' ? [one as string | number] : one;
}

type Work = Map<string, FormSpec>;

const sameJson = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

const fieldProps = (field: Field) =>
  Object.entries(field).filter(([name]) => name !== 'id' && name !== 'origin' && name !== 'edited');

function changedProps(before: Field, after: Field): string[] {
  const names = new Set([...fieldProps(before), ...fieldProps(after)].map(([name]) => name));
  return [...names].filter(
    (name) =>
      !sameJson((before as Record<string, unknown>)[name], (after as Record<string, unknown>)[name])
  );
}

/** Fields the chat added belong to the AI, like generated ones: a later chat edit of them is not "fields you edited". */
function markAdded(after: FormSpec, before: FormSpec | undefined): FormSpec {
  const known = new Set((before?.fields ?? []).map((field) => field.id));
  if (after.fields.every((field) => known.has(field.id))) return after;
  return {
    ...after,
    fields: after.fields.map((field) => {
      if (known.has(field.id)) return field;
      const { edited: _edited, ...rest } = field;
      void _edited;
      return { ...rest, origin: 'ai' as const };
    }),
  };
}

const FORM_PROPS = ['title', 'description', 'submitLabel', 'columns'] as const;

function diffForm(
  before: FormSpec | undefined,
  after: FormSpec,
  moved: ReadonlySet<string>
): FormChange[] {
  const taskId = after.taskId;
  const changes: FormChange[] = [];
  const what = before ? FORM_PROPS.filter((name) => !sameJson(before[name], after[name])) : [];
  if (what.length > 0) changes.push({ kind: 'form', taskId, what: [...what] });
  const was = new Map((before?.fields ?? []).map((field) => [field.id, field]));
  const now = new Map(after.fields.map((field) => [field.id, field]));
  for (const field of before?.fields ?? []) {
    if (!now.has(field.id))
      changes.push({ kind: 'removed', taskId, label: field.label || field.kind, what: [] });
  }
  for (const field of after.fields) {
    const old = was.get(field.id);
    if (!old) changes.push({ kind: 'added', taskId, label: field.label || field.kind, what: [] });
    else {
      const props = changedProps(old, field);
      if (props.length > 0)
        changes.push({ kind: 'updated', taskId, label: field.label || field.kind, what: props });
    }
  }
  // A move shifts the others too; only the fields an op moved are named, and only when the order of the survivors changed.
  const keptBefore = (before?.fields ?? [])
    .filter((field) => now.has(field.id))
    .map((field) => field.id);
  const keptAfter = after.fields.filter((field) => was.has(field.id)).map((field) => field.id);
  if (!sameJson(keptBefore, keptAfter)) {
    for (const id of keptAfter) {
      if (moved.has(fieldKey(taskId, id)) && keptBefore.indexOf(id) !== keptAfter.indexOf(id)) {
        changes.push({
          kind: 'moved',
          taskId,
          label: now.get(id)!.label || now.get(id)!.kind,
          what: [],
        });
      }
    }
  }
  return changes;
}

/**
 * Applies `ops` (no `clarify` or `unsupported`) to the forms of `targets`. A form of a task without one
 * is made when an op adds a field to it; a made form with no fields is dropped.
 */
export function applyFormEdit(
  targets: readonly EditTarget[],
  aliases: Aliases,
  ops: readonly FormEditOp[],
  options: ApplyOptions = {}
): FormEditApplied {
  const work: Work = new Map(
    targets.map((target) => [target.taskId, target.form ?? createFormSpec(target.taskId)])
  );
  const diagnostics: FormEditDiagnostic[] = [];
  const moved = new Set<string>();
  const idSource = { newId: options.newId };

  const formOfAlias = (name: string): { taskId: string; spec: FormSpec } | string => {
    const taskId = aliases.forms.get(name);
    return taskId === undefined ? `unknown form "${name}"` : { taskId, spec: work.get(taskId)! };
  };
  const fieldOfAlias = (
    name: string
  ): { taskId: string; spec: FormSpec; field: Field } | string => {
    const ref = aliases.fields.get(name);
    if (!ref) return `unknown field "${name}"`;
    const spec = work.get(ref.taskId)!;
    const field = spec.fields.find((entry) => entry.id === ref.id);
    return field
      ? { taskId: ref.taskId, spec, field }
      : `field "${name}" was removed earlier in this reply`;
  };
  const commit = (taskId: string, result: OpResult): string | null => {
    if (!result.ok) return failText(result);
    work.set(taskId, result.spec);
    return null;
  };

  /** The key the model asked for when it is free and valid; else one made from it, with a diagnostic. */
  const keyFor = (
    spec: FormSpec,
    wanted: string | undefined,
    exceptId?: string
  ): string | undefined => {
    if (wanted === undefined || wanted === '') return undefined;
    const taken = new Set(
      spec.fields.filter((field) => field.id !== exceptId).map((field) => field.key)
    );
    if (isValidKey(wanted) && !taken.has(wanted)) return wanted;
    const key = uniqueKey(isValidKey(wanted) ? wanted : keyFromLabel(wanted, 'field'), taken);
    diagnostics.push({ code: 'keyFallback', text: `key "${wanted.slice(0, 60)}" became "${key}"` });
    return key;
  };

  const condFor = (taskId: string, cond: EditCond): Cond | string => {
    const ref = fieldOfAlias(cond.field);
    if (typeof ref === 'string') return ref;
    if (ref.taskId !== taskId) return `showIf refers to "${cond.field}", a field of another form`;
    const value = condValue(ref.field, cond);
    return { field: ref.field.key, op: cond.op, ...(value !== undefined ? { value } : {}) } as Cond;
  };

  const step = (op: FormEditOp): string | null => {
    switch (op.op) {
      case 'addField': {
        const target = formOfAlias(op.form);
        if (typeof target === 'string') return target;
        const { taskId, spec } = target;
        let afterId: string | undefined;
        let index: number | undefined;
        if (op.after === 'start') index = 0;
        else if (op.after !== undefined) {
          const anchor = fieldOfAlias(op.after);
          if (typeof anchor === 'string') return anchor;
          if (anchor.taskId !== taskId) return `"${op.after}" is a field of another form`;
          afterId = anchor.field.id;
        }
        let showIf: Cond | undefined;
        if (op.showIf) {
          const cond = condFor(taskId, op.showIf);
          if (typeof cond === 'string') return cond;
          showIf = cond;
        }
        const draft: FieldDraft = {
          kind: op.kind,
          label: op.label ?? '',
          key: keyFor(spec, op.key),
          required: op.required || undefined,
          help: op.help,
          placeholder: op.placeholder,
          format: op.format,
          width: op.width,
          text: op.text,
          options: op.options ? optionsFor(op.options) : undefined,
          showIf,
        };
        return commit(taskId, addField(spec, draft, { afterId, index, ...idSource }));
      }
      case 'removeField': {
        const found = fieldOfAlias(op.id);
        if (typeof found === 'string') return found;
        return commit(found.taskId, removeField(found.spec, found.field.id));
      }
      case 'moveField': {
        const found = fieldOfAlias(op.id);
        if (typeof found === 'string') return found;
        const anchorAlias = op.after ?? op.before!;
        const rest = found.spec.fields.filter((field) => field.id !== found.field.id);
        let to: number;
        if (op.after === 'start') to = 0;
        else {
          const anchor = fieldOfAlias(anchorAlias);
          if (typeof anchor === 'string') return anchor;
          if (anchor.taskId !== found.taskId) return `"${anchorAlias}" is a field of another form`;
          if (anchor.field.id === found.field.id) return 'a field cannot be moved next to itself';
          const at = rest.findIndex((field) => field.id === anchor.field.id);
          to = op.after !== undefined ? at + 1 : at;
        }
        moved.add(fieldKey(found.taskId, found.field.id));
        return commit(found.taskId, moveField(found.spec, found.field.id, to));
      }
      case 'updateField': {
        const found = fieldOfAlias(op.id);
        if (typeof found === 'string') return found;
        const { taskId, spec, field } = found;
        if (field.kind === 'display')
          return `"${op.id}" is a copy from an earlier step and is read-only`;
        const patch: Record<string, unknown> = {};
        for (const name of ['label', 'help', 'placeholder', 'format', 'width', 'text'] as const)
          if (op[name] !== undefined) patch[name] = op[name];
        if (op.required !== undefined) patch.required = op.required || undefined;
        if (op.key !== undefined && op.key !== field.key) {
          const key = keyFor(spec, op.key, field.id);
          if (key !== undefined && key !== field.key) patch.key = key;
        }
        if (op.options !== undefined) {
          if (!isChoiceKind(field.kind))
            return `options only fit select, radio and checklist; "${op.id}" is ${field.kind}`;
          const next = optionsFor(op.options, field.options);
          patch.options = next;
          const values = new Set(next.map((option) => option.value));
          const fallback = field.defaultValue;
          if (
            Array.isArray(fallback)
              ? !fallback.every((value) => values.has(value))
              : typeof fallback === 'string' && !values.has(fallback)
          ) {
            patch.defaultValue = undefined;
          }
        }
        if (op.rules !== undefined) {
          if ('pattern' in op.rules || 'patternMessage' in op.rules)
            return 'a custom pattern is not allowed; use a preset or say it is unsupported';
          patch.rules = { ...field.rules, ...op.rules };
        }
        for (const name of op.clear ?? []) patch[name] = undefined;
        return commit(taskId, updateField(spec, field.id, patch as FieldPatch));
      }
      case 'changeKind': {
        const found = fieldOfAlias(op.id);
        if (typeof found === 'string') return found;
        if (found.field.kind === 'display')
          return `"${op.id}" is a copy from an earlier step and is read-only`;
        const extra = op.options
          ? { options: optionsFor(op.options, found.field.options) }
          : undefined;
        return commit(found.taskId, changeKind(found.spec, found.field.id, op.kind, extra));
      }
      case 'setCondition': {
        const found = fieldOfAlias(op.id);
        if (typeof found === 'string') return found;
        let showIf: Cond | undefined;
        if (op.when) {
          const cond = condFor(found.taskId, op.when);
          if (typeof cond === 'string') return cond;
          showIf = cond;
        }
        return commit(found.taskId, updateField(found.spec, found.field.id, { showIf }));
      }
      case 'updateForm': {
        const target = formOfAlias(op.form);
        if (typeof target === 'string') return target;
        // An empty text clears the setting.
        const blank = (value: string | undefined) =>
          value === undefined ? undefined : value.trim() || undefined;
        const patch = {
          ...(op.title !== undefined ? { title: blank(op.title) } : {}),
          ...(op.description !== undefined ? { description: blank(op.description) } : {}),
          ...(op.submitLabel !== undefined ? { submitLabel: blank(op.submitLabel) } : {}),
          ...(op.columns !== undefined ? { columns: op.columns } : {}),
        };
        return commit(target.taskId, updateForm(target.spec, patch));
      }
      default:
        return `"${op.op}" does not change a form`;
    }
  };

  for (let index = 0; index < ops.length; index++) {
    const text = step(ops[index]!);
    if (text !== null) return { ok: false, opIndex: index, text };
  }

  const forms: FormSpec[] = [];
  const changes: FormChange[] = [];
  const touchedProtected: ProtectedField[] = [];
  const newForms: string[] = [];
  for (const target of targets) {
    const after = markAdded(work.get(target.taskId)!, target.form);
    if (!target.form && after.fields.length === 0) continue;
    if (target.form && sameJson(target.form, after)) continue;
    forms.push(after);
    if (!target.form) newForms.push(target.taskId);
    changes.push(...diffForm(target.form, after, moved));
    const now = new Map(after.fields.map((field) => [field.id, field]));
    for (const field of target.form?.fields ?? []) {
      if (!isProtected(field)) continue;
      const next = now.get(field.id);
      if (!next || changedProps(field, next).length > 0)
        touchedProtected.push({ taskId: target.taskId, label: field.label || field.kind });
    }
  }
  return { ok: true, forms, changes, touchedProtected, newForms, diagnostics };
}
