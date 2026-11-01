import { condCycleKeys } from './formConditions';
import {
  FORM_LIMITS,
  isChoiceKind,
  isInputKind,
  isValidKey,
  variableTypeOf,
  type AiVariable,
  type Field,
  type FormSpec,
} from './formSpec';

/**
 * Validation reports problems; it never blocks saving. `code` + `params` let the UI localize;
 * `message` is a plain English fallback for logs and tests.
 */
export type FormIssueCode =
  | 'keyInvalid'
  | 'keyDuplicate'
  | 'labelEmpty'
  | 'optionsMissing'
  | 'optionDuplicate'
  | 'rangeInvalid'
  | 'patternInvalid'
  | 'patternRisky'
  | 'dateRangeInvalid'
  | 'defaultMismatch'
  | 'condSelf'
  | 'condRefMissing'
  | 'condCycle'
  | 'condValueUnknown'
  | 'keyTypeConflict'
  | 'displayNoSource'
  | 'gatewayNoDecision';

export interface FormIssue {
  severity: 'error' | 'warning';
  code: FormIssueCode;
  taskId: string;
  fieldId?: string;
  fieldKey?: string;
  params?: Record<string, string | number>;
  message: string;
}

function dateBound(v: string): { rel: boolean; n: number } | undefined {
  if (v.startsWith('today')) return { rel: true, n: v === 'today' ? 0 : Number(v.slice(5)) };
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isNaN(t) ? undefined : { rel: false, n: t / 86_400_000 };
}

/** Nested quantifiers such as `(a+)+` can backtrack badly. A cheap heuristic, not a proof. */
const RISKY_PATTERN = /\([^)]*[+*][^)]*\)[+*{]/;

function valueMismatch(f: Field): string | undefined {
  const d = f.defaultValue;
  if (d === undefined) return undefined;
  const values = f.options?.map((o) => o.value) ?? [];
  switch (f.kind) {
    case 'select':
    case 'radio':
      return typeof d === 'string' && values.includes(d)
        ? undefined
        : 'default is not one of the options';
    case 'checklist':
      return Array.isArray(d) && d.every((x) => values.includes(x))
        ? undefined
        : 'default is not one of the options';
    case 'number':
    case 'currency': {
      if (typeof d !== 'number') return 'default is not a number';
      const { min, max } = f.rules ?? {};
      if ((min !== undefined && d < min) || (max !== undefined && d > max))
        return 'default is outside min/max';
      return undefined;
    }
    case 'boolean':
      return typeof d === 'boolean' ? undefined : 'default is not yes/no';
    case 'text':
    case 'textarea': {
      if (typeof d !== 'string') return 'default is not text';
      const max = f.rules?.maxLength;
      return max !== undefined && d.length > max ? 'default is longer than maxLength' : undefined;
    }
    default:
      return undefined;
  }
}

export function validateForm(form: FormSpec): FormIssue[] {
  const issues: FormIssue[] = [];
  const add = (
    f: Field,
    severity: FormIssue['severity'],
    code: FormIssueCode,
    message: string,
    params?: FormIssue['params']
  ) =>
    issues.push({
      severity,
      code,
      taskId: form.taskId,
      fieldId: f.id,
      fieldKey: f.key,
      params,
      message,
    });

  const byKey = new Map<string, Field>();
  const seenKeys = new Set<string>();
  for (const f of form.fields) {
    if (seenKeys.has(f.key)) add(f, 'error', 'keyDuplicate', `Key "${f.key}" is used twice`);
    seenKeys.add(f.key);
    if (!byKey.has(f.key)) byKey.set(f.key, f);
  }

  for (const f of form.fields) {
    if (!isValidKey(f.key))
      add(f, 'error', 'keyInvalid', `Key "${f.key}" must be camelCase English`);
    if (f.label.trim() === '' && f.kind !== 'divider' && f.kind !== 'info')
      add(f, 'error', 'labelEmpty', 'Label is empty');

    if (isChoiceKind(f.kind)) {
      if (!f.options?.length) add(f, 'error', 'optionsMissing', `${f.kind} has no options`);
      else if (new Set(f.options.map((o) => o.value)).size !== f.options.length)
        add(f, 'error', 'optionDuplicate', 'Two options share a value');
    }

    const r = f.rules;
    if (r) {
      if (r.min !== undefined && r.max !== undefined && r.min > r.max)
        add(f, 'error', 'rangeInvalid', 'min is greater than max', { min: r.min, max: r.max });
      if (r.minLength !== undefined && r.maxLength !== undefined && r.minLength > r.maxLength)
        add(f, 'error', 'rangeInvalid', 'minLength is greater than maxLength', {
          min: r.minLength,
          max: r.maxLength,
        });
      if (r.pattern !== undefined) {
        try {
          new RegExp(r.pattern);
          if (r.pattern.length > FORM_LIMITS.pattern)
            add(f, 'error', 'patternInvalid', 'Pattern is too long');
          else if (RISKY_PATTERN.test(r.pattern))
            add(f, 'warning', 'patternRisky', 'Pattern has nested quantifiers');
        } catch {
          add(f, 'error', 'patternInvalid', 'Pattern is not a valid regular expression');
        }
      }
      if (r.dateMin !== undefined && r.dateMax !== undefined) {
        const a = dateBound(r.dateMin);
        const b = dateBound(r.dateMax);
        if (a && b && a.rel === b.rel && a.n > b.n)
          add(f, 'error', 'dateRangeInvalid', 'dateMin is after dateMax');
      }
    }

    const mismatch = valueMismatch(f);
    if (mismatch) add(f, 'warning', 'defaultMismatch', mismatch);

    if (f.showIf) {
      const cond = f.showIf;
      const target = byKey.get(cond.field);
      if (cond.field === f.key) add(f, 'error', 'condSelf', 'Field depends on itself');
      else if (!target)
        add(
          f,
          'warning',
          'condRefMissing',
          `Condition refers to unknown field "${cond.field}"; the field is shown`,
          { ref: cond.field }
        );
      else if (
        (cond.op === 'eq' || cond.op === 'neq') &&
        typeof cond.value === 'string' &&
        (target.kind === 'select' || target.kind === 'radio') &&
        target.options &&
        !target.options.some((o) => o.value === cond.value)
      )
        add(
          f,
          'warning',
          'condValueUnknown',
          `"${cond.value}" is not an option of "${cond.field}"`,
          { ref: cond.field }
        );
    }
  }

  const cycle = new Set(condCycleKeys(form.fields));
  for (const f of form.fields)
    if (cycle.has(f.key)) add(f, 'error', 'condCycle', 'Conditions depend on each other in a loop');

  return issues;
}

export interface CrossFormOptions {
  /** Upstream task ids per task. Absent: every earlier form in the list counts as upstream. */
  upstream?: Readonly<Record<string, readonly string[]>>;
  /** The shared dictionary; field kinds are compared with it too. */
  variables?: readonly AiVariable[];
  /** Tasks directly followed by an exclusive or inclusive gateway. */
  gatewayTasks?: ReadonlySet<string>;
}

const DECISION_KINDS = new Set(['boolean', 'select', 'radio', 'number', 'currency', 'date']);

/** Per-form issues plus checks across forms. `forms` is expected in flow order. */
export function validateForms(
  forms: readonly FormSpec[],
  opts: CrossFormOptions = {}
): FormIssue[] {
  const issues = forms.flatMap(validateForm);
  const index = new Map(forms.map((f, i) => [f.taskId, i]));
  const dictType = new Map(opts.variables?.map((v) => [v.key, v.type]));
  const seen = new Map<string, { type: string; taskId: string }>();

  forms.forEach((form, i) => {
    const upstreamIds = opts.upstream?.[form.taskId] ?? forms.slice(0, i).map((f) => f.taskId);
    const upstreamForms = upstreamIds
      .map((id) => forms[index.get(id) ?? -1])
      .filter((f): f is FormSpec => !!f);

    for (const f of form.fields) {
      const type = variableTypeOf(f.kind);
      if (type && f.kind !== 'display') {
        const known = dictType.get(f.key);
        const dictConflict =
          known !== undefined && known !== type && !(known === 'enum' && type === 'list');
        const prior = seen.get(f.key);
        if (dictConflict || (prior && prior.type !== type))
          issues.push({
            severity: 'warning',
            code: 'keyTypeConflict',
            taskId: form.taskId,
            fieldId: f.id,
            fieldKey: f.key,
            params: { type, other: dictConflict ? known : prior!.type },
            message: `Key "${f.key}" has type ${type} here but ${dictConflict ? known : prior!.type} ${dictConflict ? 'in the variable list' : `in ${prior!.taskId}`}`,
          });
        if (!prior) seen.set(f.key, { type, taskId: form.taskId });
      }

      if (f.kind === 'display') {
        const hasSource = upstreamForms.some((u) =>
          u.fields.some((x) => x.key === f.key && x.kind !== 'display' && isInputKind(x.kind))
        );
        const viaChain = upstreamForms.some((u) =>
          u.fields.some((x) => x.key === f.key && x.kind === 'display')
        );
        if (!hasSource && !viaChain)
          issues.push({
            severity: 'warning',
            code: 'displayNoSource',
            taskId: form.taskId,
            fieldId: f.id,
            fieldKey: f.key,
            message: `Display field "${f.key}" has no earlier form that collects it`,
          });
      }
    }

    if (
      opts.gatewayTasks?.has(form.taskId) &&
      !form.fields.some((f) => !f.readOnly && DECISION_KINDS.has(f.kind))
    )
      issues.push({
        severity: 'warning',
        code: 'gatewayNoDecision',
        taskId: form.taskId,
        message: 'The gateway after this task has no field to decide on',
      });
  });

  return issues;
}
