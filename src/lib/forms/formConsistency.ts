import type { FormContext } from './formContext';
import type { FormDiagnostic } from './formNormalize';
import { validateForms, type FormIssue } from './formValidate';
import {
  AiFieldSchema,
  FORM_LIMITS,
  allowedProps,
  allowedRules,
  isChoiceKind,
  isInputKind,
  omitKeys,
  variableTypeOf,
  type AiField,
  type AiTaskForm,
  type AiVariable,
  type FieldKind,
  type FormSpec,
  type VariableType,
} from './formSpec';

/**
 * Cross-form fixes on the AI result (plan 5.3): one type per key across forms and the shared
 * dictionary, and `display` fields that name a source. Runs after normalization, per batch, with
 * the forms of earlier batches or of the store as ground truth. It never invents data: what it
 * cannot repair stays and `validateForms` reports it.
 */

export interface KnownField {
  key: string;
  kind: FieldKind;
}

export interface ConsistencyInput {
  /** Forms to fix (any order; they are walked in flow order). */
  forms: readonly AiTaskForm[];
  /** The model's dictionary for this batch. */
  variables: readonly AiVariable[];
  ctx: FormContext;
  /** Forms that already exist and are not being written now: earlier batches, stored forms. */
  known?: ReadonlyMap<string, readonly KnownField[]>;
}

export interface ConsistencyResult {
  forms: AiTaskForm[];
  /** The dictionary after the fixes: known forms first, then the model's, then new keys. */
  variables: AiVariable[];
  diagnostics: FormDiagnostic[];
}

type DictType = VariableType;

/** Dictionary type of a field kind; `null` when the field makes no variable. */
function dictTypeOf(kind: FieldKind): DictType | null {
  const t = variableTypeOf(kind);
  if (t === null) return null;
  if (t === 'file') return 'text';
  if (t === 'list') return 'enum';
  return t;
}

/** Does a field of `kind` agree with a dictionary entry of `type`? */
function agrees(type: DictType, kind: FieldKind): boolean {
  const own = variableTypeOf(kind);
  if (own === null) return true;
  if (own === 'file') return type === 'text';
  if (own === 'list') return type === 'enum';
  return own === type;
}

const KIND_FOR_TYPE: Record<Exclude<DictType, 'enum'>, FieldKind> = {
  text: 'text',
  number: 'number',
  date: 'date',
  boolean: 'boolean',
};

/** The field written as another kind. Only props the new kind takes are carried over. */
function asKind(f: AiField, kind: FieldKind, options?: AiField['options']): AiField | null {
  const allowed = allowedProps(kind);
  const base = omitKeys(f, ['defaultValue', 'sourceTaskId', 'rules', 'options']);
  const next: Record<string, unknown> = Object.fromEntries(
    Object.entries(base).filter(([k]) => allowed.includes(k))
  );
  next.kind = kind;
  if (f.rules) {
    const rules = Object.fromEntries(
      Object.entries(f.rules).filter(([r]) => (allowedRules(kind) as readonly string[]).includes(r))
    );
    if (Object.keys(rules).length) next.rules = rules;
  }
  if (isChoiceKind(kind) && options?.length) next.options = options;
  const parsed = AiFieldSchema.safeParse(next);
  return parsed.success ? parsed.data : null;
}

function retype(f: AiField, entry: AiVariable): AiField | null {
  if (entry.type === 'enum') {
    const options = f.options?.length ? f.options : entry.options;
    if (!options?.length) return null;
    return asKind(f, isChoiceKind(f.kind) ? f.kind : 'select', options);
  }
  return asKind(f, KIND_FOR_TYPE[entry.type]);
}

export function fixAiForms(input: ConsistencyInput): ConsistencyResult {
  const { ctx } = input;
  const diagnostics: FormDiagnostic[] = [];
  const known = input.known ?? new Map<string, readonly KnownField[]>();
  const dict = new Map<string, AiVariable>();

  // Ground truth first: forms that already exist decide a key's type.
  const rank = (id: string) => {
    const i = ctx.taskIds.indexOf(id);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  for (const id of [...known.keys()].sort((a, b) => rank(a) - rank(b)))
    for (const f of known.get(id)!) {
      const type = f.kind === 'display' ? null : dictTypeOf(f.kind);
      if (type && !dict.has(f.key)) dict.set(f.key, { key: f.key, type, label: f.key });
    }
  for (const v of input.variables) if (!dict.has(v.key)) dict.set(v.key, v);

  const byTask = new Map<string, AiTaskForm>(input.forms.map((f) => [f.taskId, f]));
  const ordered = [...input.forms].sort((a, b) => rank(a.taskId) - rank(b.taskId));
  const fixed = new Map<string, AiTaskForm>();

  const fieldsOf = (taskId: string): readonly KnownField[] | undefined =>
    fixed.get(taskId)?.fields ?? byTask.get(taskId)?.fields ?? known.get(taskId);

  for (const form of ordered) {
    const fields: AiField[] = [];
    for (const original of form.fields) {
      let f = original;
      const diag = (message: string, detail?: string, level: FormDiagnostic['level'] = 'warn') =>
        diagnostics.push({ level, message, detail, taskId: form.taskId, key: f.key });

      if (f.kind === 'display') {
        const sources = ctx.ancestors[form.taskId] ?? [];
        const withInput = sources.find((id) =>
          fieldsOf(id)?.some((x) => x.key === f.key && x.kind !== 'display' && isInputKind(x.kind))
        );
        const withDisplay = sources.find((id) =>
          fieldsOf(id)?.some((x) => x.key === f.key && x.kind === 'display')
        );
        const source = withInput ?? withDisplay;
        if (source) {
          if (f.sourceTaskId !== source) f = { ...f, sourceTaskId: source };
        } else if (sources.some((id) => !fieldsOf(id))) {
          diag('Form display source not known yet', 'a task before it has no form', 'info');
        } else {
          const entry = dict.get(f.key);
          const kind: FieldKind =
            entry && entry.type !== 'enum' ? KIND_FOR_TYPE[entry.type] : 'text';
          const input = asKind(f, kind);
          if (input) {
            diag('Form display without source became an input', `${f.key} -> ${kind}`);
            f = input;
          } else diag('Form display without source', f.key);
        }
      }

      const type = f.kind === 'display' ? null : dictTypeOf(f.kind);
      if (type) {
        const entry = dict.get(f.key);
        if (!entry) {
          dict.set(f.key, {
            key: f.key,
            type,
            label: f.label || f.key,
            ...(type === 'enum' && f.options?.length ? { options: f.options } : {}),
          });
        } else if (!agrees(entry.type, f.kind)) {
          const retyped = retype(f, entry);
          if (retyped) {
            diag('Form field type fixed', `${f.key}: ${f.kind} -> ${retyped.kind} (${entry.type})`);
            f = retyped;
          } else {
            // Nothing to turn the field into (an enum without options): the dictionary follows the field.
            diag('Form variable type follows its field', `${f.key}: ${entry.type} -> ${type}`);
            dict.set(f.key, { key: f.key, type, label: entry.label });
          }
        }
      }
      fields.push(f);
    }
    fixed.set(form.taskId, { taskId: form.taskId, fields });
  }

  return {
    forms: input.forms.map((f) => fixed.get(f.taskId)!),
    variables: [...dict.values()].slice(0, FORM_LIMITS.variables),
    diagnostics,
  };
}

/**
 * `validateForms` with the context wired in: forms in flow order, ancestors as upstream, the
 * gateway tasks. Keys used by a file field leave the dictionary (it has no file type).
 */
export function checkForms(
  forms: readonly FormSpec[],
  ctx: FormContext,
  variables: readonly AiVariable[] = []
): FormIssue[] {
  const rank = (id: string) => {
    const i = ctx.taskIds.indexOf(id);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  const ordered = [...forms].sort((a, b) => rank(a.taskId) - rank(b.taskId));
  const fileKeys = new Set(
    ordered.flatMap((f) => f.fields.filter((x) => x.kind === 'file').map((x) => x.key))
  );
  return validateForms(ordered, {
    upstream: ctx.ancestors,
    variables: variables.filter((v) => !fileKeys.has(v.key)),
    gatewayTasks: ctx.gatewayTasks,
  });
}
