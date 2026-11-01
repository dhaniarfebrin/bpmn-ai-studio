import { scrubInternal } from '../disclosure';
import {
  AiFieldSchema,
  AiVariableSchema,
  FIELD_KINDS,
  WIDTHS,
  FORM_LIMITS,
  allowedProps,
  allowedRules,
  isChoiceKind,
  isInputKind,
  isLayoutKind,
  isValidKey,
  keyFromLabel,
  omitKeys,
  uniqueKey,
  type AiField,
  type AiTaskForm,
  type AiVariable,
  type FieldKind,
  type FieldOption,
  type VariableType,
} from './formSpec';

/**
 * Fixes known slips of LLM output before zod sees it (spike F-0): variable type `textarea`,
 * a yes/no decision written as radio, flat `min`/`max`, aliases for kinds and operators, non-camelCase keys,
 * over-long text. Everything it cannot repair is dropped with a diagnostic; valid parts are kept.
 */

export interface FormDiagnostic {
  level: 'warn' | 'info';
  message: string;
  detail?: string;
  taskId?: string;
  key?: string;
}

export interface NormalizedAi {
  variables: AiVariable[];
  forms: AiTaskForm[];
  diagnostics: FormDiagnostic[];
}

export interface NormalizeOptions {
  /** User Task ids of the graph. A form for any other id is ignored. */
  taskIds?: ReadonlySet<string>;
  /** Cap per form. Default: the AI limit. */
  maxFields?: number;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v.trim() : undefined);

const VARIABLE_TYPE_ALIASES: Record<string, VariableType> = {
  text: 'text',
  string: 'text',
  textarea: 'text',
  email: 'text',
  phone: 'text',
  url: 'text',
  file: 'text',
  number: 'number',
  integer: 'number',
  int: 'number',
  long: 'number',
  float: 'number',
  decimal: 'number',
  currency: 'number',
  date: 'date',
  datetime: 'date',
  time: 'date',
  boolean: 'boolean',
  bool: 'boolean',
  checkbox: 'boolean',
  enum: 'enum',
  select: 'enum',
  radio: 'enum',
  checklist: 'enum',
  multiselect: 'enum',
  dropdown: 'enum',
};

const KIND_ALIASES: Record<string, { kind: FieldKind; format?: 'email' | 'phone' | 'url' }> = {
  string: { kind: 'text' },
  input: { kind: 'text' },
  email: { kind: 'text', format: 'email' },
  phone: { kind: 'text', format: 'phone' },
  tel: { kind: 'text', format: 'phone' },
  url: { kind: 'text', format: 'url' },
  longtext: { kind: 'textarea' },
  integer: { kind: 'number' },
  decimal: { kind: 'number' },
  money: { kind: 'currency' },
  datetime: { kind: 'date' },
  checkbox: { kind: 'boolean' },
  bool: { kind: 'boolean' },
  yesno: { kind: 'boolean' },
  dropdown: { kind: 'select' },
  multiselect: { kind: 'checklist' },
  checkboxes: { kind: 'checklist' },
  upload: { kind: 'file' },
  attachment: { kind: 'file' },
  readonly: { kind: 'display' },
  heading: { kind: 'section' },
  separator: { kind: 'divider' },
  hr: { kind: 'divider' },
  note: { kind: 'info' },
  callout: { kind: 'info' },
};

const OP_ALIASES: Record<string, string> = {
  '==': 'eq',
  '=': 'eq',
  equals: 'eq',
  '!=': 'neq',
  '<>': 'neq',
  notequals: 'neq',
  '>': 'gt',
  '>=': 'gte',
  '<': 'lt',
  '<=': 'lte',
  notempty: 'filled',
  exists: 'filled',
  isempty: 'empty',
};

const YES = new Set(['yes', 'true', 'ya']);
const NO = new Set(['no', 'false', 'tidak']);

function clip(s: string, max: number): string {
  return s.length > max ? s.slice(0, max).trimEnd() : s;
}

function num(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return undefined;
}

function bool(v: unknown): boolean | undefined {
  if (typeof v === 'boolean') return v;
  if (v === 'true') return true;
  if (v === 'false') return false;
  return undefined;
}

/** camelCase key from whatever the model wrote, or undefined when nothing usable is left. */
function cleanKey(v: unknown): string | undefined {
  const s = str(v);
  if (!s) return undefined;
  if (isValidKey(s)) return s;
  const k = keyFromLabel(s, '');
  return isValidKey(k) ? k : undefined;
}

function cleanOptions(v: unknown): FieldOption[] {
  if (!Array.isArray(v)) return [];
  const out: FieldOption[] = [];
  const seen = new Set<string>();
  for (const raw of v) {
    let value: string | undefined;
    let label: string | undefined;
    if (typeof raw === 'string') {
      label = raw.trim();
      value = keyFromLabel(label, '');
    } else if (isObj(raw)) {
      label = str(raw.label) ?? (typeof raw.value === 'number' ? String(raw.value) : undefined);
      value = str(raw.value) ?? (typeof raw.value === 'number' ? String(raw.value) : undefined);
      if (!value && label) value = keyFromLabel(label, '');
      if (!label && value) label = value;
    }
    if (!value || !label || seen.has(value)) continue;
    seen.add(value);
    out.push({
      value: clip(value, FORM_LIMITS.optionValue),
      label: clip(label, FORM_LIMITS.label),
    });
    if (out.length >= FORM_LIMITS.options) break;
  }
  return out;
}

function isYesNo(options: FieldOption[]): boolean {
  if (options.length !== 2) return false;
  const vals = options.map((o) => o.value.toLowerCase());
  return vals.some((v) => YES.has(v)) && vals.some((v) => NO.has(v));
}

const toBoolLiteral = (v: unknown): boolean | undefined =>
  typeof v === 'boolean'
    ? v
    : typeof v === 'string'
      ? YES.has(v.toLowerCase())
        ? true
        : NO.has(v.toLowerCase())
          ? false
          : undefined
      : undefined;

/** Keep only valid props: on a zod failure, drop the offending optional prop (or rule) and retry. */
function parseField(candidate: Obj, diags: FormDiagnostic[], taskId: string): AiField | null {
  const protectedProps = new Set(['key', 'kind', 'label']);
  let current = candidate;
  for (let attempt = 0; attempt < 8; attempt++) {
    const parsed = AiFieldSchema.safeParse(current);
    if (parsed.success) return parsed.data;
    const next: Obj = { ...current };
    let changed = false;
    for (const issue of parsed.error.issues) {
      const [prop, sub] = issue.path;
      if (typeof prop !== 'string') return null;
      if (
        protectedProps.has(prop) ||
        (prop === 'options' && isChoiceKind(current.kind as FieldKind))
      ) {
        diags.push({
          level: 'warn',
          message: 'Form field dropped',
          detail: `${prop}: ${issue.message}`,
          taskId,
          key: str(current.key),
        });
        return null;
      }
      if (prop === 'rules' && typeof sub === 'string' && isObj(next.rules)) {
        next.rules = omitKeys(next.rules, [sub]);
      } else delete next[prop];
      diags.push({
        level: 'info',
        message: 'Form field property dropped',
        detail: `${[prop, sub].filter(Boolean).join('.')}: ${issue.message}`,
        taskId,
        key: str(current.key),
      });
      changed = true;
    }
    if (!changed) return null;
    current = next;
  }
  return null;
}

interface NormalizedField {
  field: AiField;
  /** The model wrote this yes/no decision as radio/select; it is now boolean. */
  fromYesNo: boolean;
  /** Raw `showIf`, checked after the whole form is known. */
  rawShowIf: unknown;
}

const FLAT_RULES = [
  'min',
  'max',
  'minLength',
  'maxLength',
  'step',
  'decimals',
  'preset',
  'dateMin',
  'dateMax',
  'disallowPast',
  'accept',
  'maxSizeMb',
  'multiple',
  'pattern',
  'patternMessage',
];
/** Every prop name the model may legitimately write somewhere; anything else is reported as unknown. */
const KNOWN_PROPS = new Set<string>([
  ...FIELD_KINDS.flatMap((k) => allowedProps(k)),
  ...FLAT_RULES,
  'readOnly',
  'disabled',
]);

/** `"kind":"half"`: the width written where the kind goes. The rules say what the field is. */
function fixWidthKind(raw: unknown, taskId: string, diags: FormDiagnostic[]): unknown {
  if (!isObj(raw)) return raw;
  const widthWord = str(raw.kind)?.toLowerCase();
  if (!widthWord || !(WIDTHS as readonly string[]).includes(widthWord)) return raw;
  const rules = isObj(raw.rules) ? raw.rules : raw;
  const has = (...names: string[]) => names.some((n) => rules[n] !== undefined);
  const inferred = has('dateMin', 'dateMax', 'disallowPast')
    ? 'date'
    : has('min', 'max', 'step', 'decimals')
      ? 'number'
      : has('accept', 'maxSizeMb', 'multiple')
        ? 'file'
        : 'text';
  diags.push({
    level: 'info',
    message: 'Form field kind fixed',
    detail: `${widthWord} -> ${inferred} (width ${widthWord})`,
    taskId,
    key: str(raw.key),
  });
  return { ...raw, kind: inferred, width: raw.width ?? widthWord };
}

function normalizeField(
  raw: unknown,
  taskId: string,
  usedKeys: Set<string>,
  diags: FormDiagnostic[]
): NormalizedField | null {
  const drop = (detail: string, key?: string) => {
    diags.push({ level: 'warn', message: 'Form field dropped', detail, taskId, key });
    return null;
  };
  if (!isObj(raw)) return drop('not an object');

  const kindName =
    str(raw.kind)
      ?.toLowerCase()
      .replace(/[\s_-]/g, '') ?? '';
  const alias = KIND_ALIASES[kindName];
  let kind: FieldKind;
  let format = raw.format;
  if ((FIELD_KINDS as readonly string[]).includes(kindName)) kind = kindName as FieldKind;
  else if (alias) {
    kind = alias.kind;
    if (alias.format && format === undefined) format = alias.format;
  } else return drop(`unknown kind "${String(raw.kind)}"`, str(raw.key));

  const out: Obj = {};
  const label = str(raw.label);
  let key = cleanKey(raw.key);
  if (!key) {
    if (isLayoutKind(kind)) key = uniqueKey(kind, usedKeys);
    else if (label && isValidKey(keyFromLabel(label, ''))) key = keyFromLabel(label, '');
    else return drop('no usable key');
    // A heading or divider needs no key from the model; a data field without one is a slip worth a retry.
    diags.push({
      level: 'info',
      message: isLayoutKind(kind) ? 'Form layout key made by code' : 'Form field key made by code',
      detail: key,
      taskId,
      key,
    });
  } else if (key !== raw.key)
    diags.push({
      level: 'info',
      message: 'Form field key normalized',
      detail: `${String(raw.key)} -> ${key}`,
      taskId,
      key,
    });
  if (usedKeys.has(key)) {
    // A repeated key is never data to throw away. A second display of the same key adds nothing; any
    // other field (a note the model reused a key for, a second divider) is real, so it gets a new key.
    if (kind === 'display') {
      diags.push({
        level: 'info',
        message: 'Form duplicate display merged',
        detail: key,
        taskId,
        key,
      });
      return null;
    }
    const unique = uniqueKey(key, usedKeys);
    diags.push({
      level: 'info',
      message: 'Form field key made unique',
      detail: `${key} -> ${unique}`,
      taskId,
      key: unique,
    });
    key = unique;
  }

  out.key = key;
  out.kind = kind;
  out.label = clip(
    label ?? (isLayoutKind(kind) && kind !== 'section' ? '' : key),
    FORM_LIMITS.label
  );

  const input = isInputKind(kind);
  const required = bool(raw.required);
  if (required !== undefined && input) out.required = required;
  for (const [prop, max] of [
    ['help', FORM_LIMITS.help],
    ['placeholder', FORM_LIMITS.placeholder],
    ['prefix', FORM_LIMITS.affix],
    ['suffix', FORM_LIMITS.affix],
    ['text', FORM_LIMITS.text],
    ['locale', 16],
    ['sourceTaskId', 200],
  ] as const) {
    const v = str(raw[prop]);
    if (v) out[prop] = clip(v, max);
  }
  const fmt = str(format)?.toLowerCase();
  if (fmt) out.format = fmt;
  if (raw.width !== undefined) out.width = raw.width;
  if (raw.tone !== undefined) out.tone = raw.tone;
  if (raw.appearance !== undefined) out.appearance = raw.appearance;
  if (raw.rows !== undefined) out.rows = num(raw.rows);
  const searchable = bool(raw.searchable);
  if (searchable !== undefined) out.searchable = searchable;
  if (typeof raw.currency === 'string') out.currency = raw.currency.trim().toUpperCase();
  if (raw.defaultValue !== undefined) out.defaultValue = raw.defaultValue;

  // Rules: the spike prompt used flat min/max; accept them (and other flat rules) next to `rules`.
  const rules: Obj = {};
  const rawRules = isObj(raw.rules) ? raw.rules : {};
  const numeric = kind === 'number' || kind === 'currency';
  const texty = kind === 'text' || kind === 'textarea';
  for (const name of FLAT_RULES) {
    const v = rawRules[name] ?? raw[name];
    if (v === undefined) continue;
    let target = name;
    if (name === 'min' && texty) target = 'minLength';
    if (name === 'max' && texty) target = 'maxLength';
    if (name === 'minLength' && numeric) continue;
    if (name === 'pattern' || name === 'patternMessage') {
      diags.push({
        level: 'info',
        message: 'Form field custom pattern dropped',
        detail: 'only presets are allowed from the AI',
        taskId,
        key,
      });
      continue;
    }
    if (!(allowedRules(kind) as readonly string[]).includes(target)) continue;
    const isNum = [
      'min',
      'max',
      'minLength',
      'maxLength',
      'step',
      'decimals',
      'maxSizeMb',
    ].includes(target);
    const isBool = ['disallowPast', 'multiple'].includes(target);
    const value = isNum ? num(v) : isBool ? bool(v) : v;
    if (value !== undefined) rules[target] = value;
  }
  for (const [lo, hi] of [
    ['min', 'max'],
    ['minLength', 'maxLength'],
  ] as const)
    if (typeof rules[lo] === 'number' && typeof rules[hi] === 'number' && rules[lo] > rules[hi]) {
      delete rules[lo];
      delete rules[hi];
      diags.push({
        level: 'info',
        message: 'Form field range dropped',
        detail: `${lo} > ${hi}`,
        taskId,
        key,
      });
    }
  if (Object.keys(rules).length) out.rules = rules;

  // Options.
  let fromYesNo = false;
  if (isChoiceKind(kind)) {
    const options = cleanOptions(raw.options);
    if (options.length === 0) {
      if (kind === 'checklist') return drop('checklist without options', key);
      out.kind = kind = 'text';
      diags.push({ level: 'info', message: 'Form field without options became text', taskId, key });
    } else if (kind !== 'checklist' && isYesNo(options)) {
      out.kind = kind = 'boolean';
      fromYesNo = true;
      diags.push({ level: 'info', message: 'Form yes/no choice became boolean', taskId, key });
      const d = toBoolLiteral(out.defaultValue);
      if (d === undefined) delete out.defaultValue;
      else out.defaultValue = d;
    } else out.options = options;
  }

  // Drop what the final kind does not take (format on a number, options on text, ...).
  const allowed = allowedProps(kind);
  for (const prop of Object.keys(out))
    if (!allowed.includes(prop)) {
      delete out[prop];
      if (prop !== 'required')
        diags.push({
          level: 'info',
          message: 'Form field property stripped',
          detail: `${prop} (kind ${kind})`,
          taskId,
          key,
        });
    }
  const stray = Object.keys(raw).filter((p) => !KNOWN_PROPS.has(p));
  if (stray.length)
    diags.push({
      level: 'info',
      message: 'Form field unknown property stripped',
      detail: stray.join(', '),
      taskId,
      key,
    });

  const field = parseField(out, diags, taskId);
  if (!field) return null;
  usedKeys.add(field.key);
  return { field, fromYesNo, rawShowIf: raw.showIf };
}

function normalizeCond(
  raw: unknown,
  ownKey: string,
  keys: ReadonlySet<string>,
  yesNoKeys: ReadonlySet<string>
): AiField['showIf'] | string {
  if (!isObj(raw)) return 'not an object';
  const field = cleanKey(raw.field);
  if (!field) return 'no field';
  if (field === ownKey) return 'refers to itself';
  if (!keys.has(field)) return `unknown field "${field}"`;
  const opName =
    str(raw.op)
      ?.toLowerCase()
      .replace(/[\s_-]/g, '') ?? '';
  const op = OP_ALIASES[opName] ?? opName;
  let value = raw.value;
  if (yesNoKeys.has(field)) {
    if (Array.isArray(value)) value = value.map((v) => toBoolLiteral(v) ?? v);
    else value = toBoolLiteral(value) ?? value;
  }
  const cond = { field, op, ...(value === undefined ? {} : { value }) };
  return cond as AiField['showIf'];
}

function normalizeVariables(raw: unknown, diags: FormDiagnostic[]): AiVariable[] {
  const out: AiVariable[] = [];
  const seen = new Set<string>();
  const list = Array.isArray(raw) ? raw : [];
  for (const item of list) {
    if (out.length >= FORM_LIMITS.variables) {
      diags.push({
        level: 'warn',
        message: 'Form variables truncated',
        detail: `limit ${FORM_LIMITS.variables}`,
      });
      break;
    }
    if (!isObj(item)) continue;
    const key = cleanKey(item.key);
    const typeName =
      str(item.type)
        ?.toLowerCase()
        .replace(/[\s_-]/g, '') ?? '';
    const type = VARIABLE_TYPE_ALIASES[typeName];
    if (!key || !type) {
      diags.push({
        level: 'warn',
        message: 'Form variable dropped',
        detail: `${String(item.key)}: ${!key ? 'bad key' : `bad type "${String(item.type)}"`}`,
      });
      continue;
    }
    if (seen.has(key)) continue;
    const candidate: Obj = { key, type, label: clip(str(item.label) ?? key, FORM_LIMITS.label) };
    if (type === 'enum') {
      const options = cleanOptions(item.options);
      if (options.length) candidate.options = options;
    }
    const parsed = AiVariableSchema.safeParse(candidate);
    if (!parsed.success) {
      diags.push({
        level: 'warn',
        message: 'Form variable dropped',
        detail: parsed.error.issues[0].message,
      });
      continue;
    }
    if (typeName !== type)
      diags.push({
        level: 'info',
        message: 'Form variable type normalized',
        detail: `${key}: ${String(item.type)} -> ${type}`,
      });
    seen.add(key);
    out.push(parsed.data);
  }
  return out;
}

/** Normalize a parsed AI reply (`{variables, forms}`) into valid, capped, de-duplicated data. */
/**
 * Text the model wrote for the people who fill the form goes through the disclosure filter: a block tag
 * or an internal term becomes plain wording. The filter list is narrow (it does not touch ordinary
 * words), so a label the process really needs stays as written.
 */
function scrubFieldText(fields: AiField[], taskId: string, diags: FormDiagnostic[]): AiField[] {
  return fields.map((field) => {
    const hits: string[] = [];
    const clean = (text: string) => {
      const out = scrubInternal(text);
      hits.push(...out.hits);
      return out.text;
    };
    const next: AiField = { ...field, label: clean(field.label) };
    for (const prop of ['help', 'placeholder', 'text'] as const) {
      const v = field[prop];
      if (v) next[prop] = clean(v);
    }
    if (field.options) next.options = field.options.map((o) => ({ ...o, label: clean(o.label) }));
    if (hits.length === 0) return field;
    diags.push({
      level: 'info',
      message: 'Form text filtered',
      detail: [...new Set(hits)].slice(0, 5).join(', '),
      taskId,
      key: field.key,
    });
    return next;
  });
}

export function normalizeAiResult(raw: unknown, opts: NormalizeOptions = {}): NormalizedAi {
  const diagnostics: FormDiagnostic[] = [];
  if (!isObj(raw)) {
    diagnostics.push({ level: 'warn', message: 'Form result is not an object' });
    return { variables: [], forms: [], diagnostics };
  }
  const variables = normalizeVariables(raw.variables, diagnostics);
  const maxFields = Math.min(opts.maxFields ?? FORM_LIMITS.aiFields, FORM_LIMITS.aiFields);
  const forms: AiTaskForm[] = [];
  const seenTasks = new Set<string>();

  for (const rawForm of Array.isArray(raw.forms) ? raw.forms : []) {
    const taskId = isObj(rawForm) ? str(rawForm.taskId) : undefined;
    if (!isObj(rawForm) || !taskId) {
      diagnostics.push({ level: 'warn', message: 'Form dropped', detail: 'no taskId' });
      continue;
    }
    if (opts.taskIds && !opts.taskIds.has(taskId)) {
      diagnostics.push({ level: 'warn', message: 'Form task ignored', detail: taskId, taskId });
      continue;
    }
    if (seenTasks.has(taskId)) {
      diagnostics.push({
        level: 'warn',
        message: 'Form dropped',
        detail: 'duplicate taskId',
        taskId,
      });
      continue;
    }

    const usedKeys = new Set<string>();
    const fields: NormalizedField[] = [];
    for (const rawField of Array.isArray(rawForm.fields) ? rawForm.fields : []) {
      if (fields.length >= maxFields) {
        diagnostics.push({
          level: 'warn',
          message: 'Form fields truncated',
          detail: `limit ${maxFields}`,
          taskId,
        });
        break;
      }
      const f = normalizeField(
        fixWidthKind(rawField, taskId, diagnostics),
        taskId,
        usedKeys,
        diagnostics
      );
      if (f) fields.push(f);
    }

    // Conditions last: they need the final key set and the yes/no conversions.
    const keys = new Set(fields.map((f) => f.field.key));
    const yesNoKeys = new Set(fields.filter((f) => f.fromYesNo).map((f) => f.field.key));
    const result: AiField[] = [];
    for (const { field, rawShowIf } of fields) {
      if (rawShowIf === undefined || !allowedProps(field.kind).includes('showIf')) {
        result.push(field);
        continue;
      }
      const cond = normalizeCond(rawShowIf, field.key, keys, yesNoKeys);
      const checked =
        typeof cond === 'string' ? null : AiFieldSchema.safeParse({ ...field, showIf: cond });
      if (checked?.success) result.push(checked.data);
      else {
        const why = typeof cond === 'string' ? cond : checked?.error.issues[0].message;
        diagnostics.push({
          level: 'info',
          message: 'Form field condition dropped',
          detail: why,
          taskId,
          key: field.key,
        });
        result.push(field);
      }
    }

    if (result.length === 0) {
      diagnostics.push({
        level: 'warn',
        message: 'Form dropped',
        detail: 'no valid fields',
        taskId,
      });
      continue;
    }
    seenTasks.add(taskId);
    forms.push({ taskId, fields: scrubFieldText(result, taskId, diagnostics) });
  }
  return { variables, forms, diagnostics };
}
