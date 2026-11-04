import type { ExecutionTarget } from '../bpmnModdle';
import type { Cond, Field, FormSpec } from './formSpec';

/**
 * FormSpec -> Camunda Forms (form-js) JSON, the `.form` file both Camunda 7 and 8 read.
 * Component types are the ones form-js ships: textfield, textarea, number, datetime, checkbox,
 * select, radio, checklist, filepicker, text, separator and button. Checked against the
 * @bpmn-io/form-js-viewer packages (1.8 to 2.1): `schemaVersion` 16 is the oldest level that holds all of
 * these but `filepicker`, which arrived in form-js 1.12 with `schemaVersion` 17. A form with a file field
 * is written as 17, every other as 16; newer viewers read both. Adornments are `appearance.prefixAdorner`
 * and `suffixAdorner`.
 *
 * Not every FormSpec setting has an exact twin; `losses` names what the file cannot hold so the
 * export can say so (KNOWN-ISSUES). The mapping is pure: nothing here reads a store.
 */
export const FORM_JS_SCHEMA_VERSION = 16;
/** The level a form needs once it has a `filepicker` component (form-js 1.12). */
export const FORM_JS_FILE_SCHEMA_VERSION = 17;

type Json = Record<string, unknown>;

export interface FormJsResult {
  schema: Json;
  /** One line per FormSpec setting the form-js file cannot express (deduplicated). */
  losses: string[];
}

const GRID = 16;
const COLUMNS = { full: 16, half: 8, third: 5 } as const;
const URL_PATTERN = '^https?://\\S+\\.\\S+$';
// What each regex preset accepts; the same patterns the preview checks (features/forms/fieldRules.ts).
const PRESET_PATTERNS = {
  email: '^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$',
  phoneId: '^(\\+62|62|0)8\\d{7,11}$',
  nik: '^\\d{16}$',
  postalCodeId: '^\\d{5}$',
  npwp: '^\\d{2}\\.?\\d{3}\\.?\\d{3}\\.?\\d-?\\d{3}\\.?\\d{3}$|^\\d{16}$',
} as const;
const ACCEPT = {
  pdf: 'application/pdf',
  image: 'image/*',
  word: '.doc,.docx',
  excel: '.xls,.xlsx',
} as const;

/** An id that is a valid XML NCName: letters, digits, `_`, `-`, `.`; not starting with a digit. */
export function ncName(raw: string, fallback = 'Form'): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_.-]/g, '_');
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : `${fallback}_${cleaned}`;
}

const feelString = (value: string) => JSON.stringify(value);

function feelValue(value: unknown, numeric: boolean): string {
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  const text = String(value);
  return numeric && text.trim() !== '' && Number.isFinite(Number(text)) ? text : feelString(text);
}

function isListField(field: Field | undefined): boolean {
  return field?.kind === 'checklist';
}

// One condition as a FEEL boolean expression.
function condExpr(cond: Cond, byKey: Map<string, Field>): string {
  const target = byKey.get(cond.field);
  const key = cond.field;
  const list = isListField(target);
  const numeric = target?.kind === 'number' || target?.kind === 'currency';
  const date = target?.kind === 'date';
  const filled = list ? `(${key} != null and count(${key}) > 0)` : `(${key} != null and ${key} != "")`;
  const one = (value: unknown) =>
    list
      ? `list contains(${key}, ${feelValue(value, false)})`
      : `${key} = ${feelValue(value, numeric)}`;
  switch (cond.op) {
    case 'filled':
      return filled;
    case 'empty':
      return `not(${filled})`;
    case 'eq':
      return one(cond.value);
    case 'neq':
      return `(${filled} and not(${one(cond.value)}))`;
    case 'in': {
      const values = Array.isArray(cond.value) ? cond.value : [];
      return values.length === 0 ? 'false' : `(${values.map(one).join(' or ')})`;
    }
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const op = { gt: '>', gte: '>=', lt: '<', lte: '<=' }[cond.op];
      if (date) return `(${key} != null and ${key} != "" and date(${key}) ${op} date(${feelString(String(cond.value))}))`;
      return `(${key} != null and ${key} ${op} ${feelValue(cond.value, true)})`;
    }
  }
}

// form-js hides a component when `conditional.hide` is true. FormSpec says when to SHOW it, and a
// missing answer (null) must hide it, so the expression falls to `true` through if/else.
function hideExpr(cond: Cond, byKey: Map<string, Field>): string {
  return `=if ${condExpr(cond, byKey)} then false else true`;
}

function widthOf(field: Field, form: FormSpec): number {
  if (field.width) return COLUMNS[field.width];
  return form.columns === 2 ? COLUMNS.half : COLUMNS.full;
}

function fieldComponent(field: Field, losses: Set<string>): Json {
  const base: Json = { id: ncName(`Field_${field.id}`) };
  const label = field.label;
  const validate: Json = {};
  if (field.required) validate.required = true;
  const rules = field.rules ?? {};
  const common = (): Json => ({
    ...(field.help ? { description: field.help } : {}),
    ...(field.readOnly ? { readonly: true } : {}),
    ...(field.defaultValue !== undefined ? { defaultValue: field.defaultValue } : {}),
  });
  const withValidate = (extra: Json = {}): Json => {
    const all = { ...validate, ...extra };
    return Object.keys(all).length > 0 ? { validate: all } : {};
  };
  const noteLoss = (setting: string, kind: string) =>
    losses.add(`${setting} of ${kind} fields is not written to the form file`);
  if (field.placeholder && field.kind !== 'select' && field.kind !== 'date') noteLoss('The placeholder', field.kind);

  switch (field.kind) {
    case 'text': {
      const extra: Json = {};
      if (rules.minLength !== undefined) extra.minLength = rules.minLength;
      if (rules.maxLength !== undefined) extra.maxLength = rules.maxLength;
      if (field.format === 'email') extra.validationType = 'email';
      else if (field.format === 'phone') extra.validationType = 'phone';
      else if (field.format === 'url') extra.pattern = URL_PATTERN;
      if (rules.preset) extra.pattern = PRESET_PATTERNS[rules.preset];
      if (rules.pattern) extra.pattern = rules.pattern;
      const appearance: Json = {
        ...(field.prefix ? { prefixAdorner: field.prefix } : {}),
        ...(field.suffix ? { suffixAdorner: field.suffix } : {}),
      };
      if (rules.patternMessage) noteLoss('The pattern message', 'text');
      return {
        ...base,
        type: 'textfield',
        label,
        key: field.key,
        ...common(),
        ...(Object.keys(appearance).length > 0 ? { appearance } : {}),
        ...withValidate(extra),
      };
    }
    case 'textarea': {
      const extra: Json = {};
      if (rules.minLength !== undefined) extra.minLength = rules.minLength;
      if (rules.maxLength !== undefined) extra.maxLength = rules.maxLength;
      if (field.rows) noteLoss('The row count', 'textarea');
      return { ...base, type: 'textarea', label, key: field.key, ...common(), ...withValidate(extra) };
    }
    case 'number':
    case 'currency': {
      const extra: Json = {};
      if (rules.min !== undefined) extra.min = rules.min;
      if (rules.max !== undefined) extra.max = rules.max;
      const appearance: Json = {};
      const prefix = field.kind === 'currency' ? field.currency : field.prefix;
      if (prefix) appearance.prefixAdorner = prefix;
      if (field.kind === 'number' && field.suffix) appearance.suffixAdorner = field.suffix;
      if (field.kind === 'currency') noteLoss('The currency formatting and locale', 'currency');
      return {
        ...base,
        type: 'number',
        label,
        key: field.key,
        ...common(),
        ...(rules.decimals !== undefined ? { decimalDigits: rules.decimals } : {}),
        ...(rules.step !== undefined ? { increment: rules.step } : {}),
        ...(Object.keys(appearance).length > 0 ? { appearance } : {}),
        ...withValidate(extra),
      };
    }
    case 'date': {
      if (rules.dateMin || rules.dateMax) noteLoss('The earliest and latest date', 'date');
      return {
        ...base,
        type: 'datetime',
        subtype: 'date',
        dateLabel: label,
        key: field.key,
        ...common(),
        ...(rules.disallowPast ? { disallowPassedDates: true } : {}),
        ...withValidate(),
      };
    }
    case 'boolean':
      return { ...base, type: 'checkbox', label, key: field.key, ...common(), ...withValidate() };
    case 'select':
    case 'radio':
    case 'checklist':
      return {
        ...base,
        type: field.kind,
        label,
        key: field.key,
        ...common(),
        ...(field.kind === 'select' && field.searchable ? { searchable: true } : {}),
        values: (field.options ?? []).map((o) => ({ label: o.label, value: o.value })),
        ...withValidate(),
      };
    case 'file': {
      const accept = (rules.accept ?? []).map((a) => (a in ACCEPT ? ACCEPT[a as keyof typeof ACCEPT] : a));
      if (rules.maxSizeMb !== undefined) noteLoss('The file size limit', 'file');
      return {
        ...base,
        type: 'filepicker',
        label,
        key: field.key,
        ...common(),
        ...(accept.length > 0 ? { accept: accept.join(',') } : {}),
        ...(rules.multiple ? { multiple: true } : {}),
        ...withValidate(),
      };
    }
    case 'display':
      // The value an earlier step collected, shown read-only through form-js templating.
      losses.add('A display field becomes a text component that reads the variable; it is not linked to the earlier task');
      return { ...base, type: 'text', text: `**${label}:** {{${field.key}}}` };
    case 'section':
      return { ...base, type: 'text', text: `### ${label}${field.help ? `\n\n${field.help}` : ''}` };
    case 'divider':
      return { ...base, type: 'separator' };
    case 'info':
      if (field.tone && field.tone !== 'neutral') losses.add('The tone (info, warning) of a note is not written to the form file');
      return { ...base, type: 'text', text: field.text ?? label };
  }
}

/** Packs components into 16-column rows in order, so the file lays out the way the preview does. */
function withLayout(items: { component: Json; columns: number }[]): Json[] {
  const out: Json[] = [];
  let row = 0;
  let used = GRID;
  for (const { component, columns } of items) {
    if (used + columns > GRID) {
      row += 1;
      used = 0;
    }
    used += columns;
    out.push({ ...component, layout: { row: `Row_${row}`, columns } });
  }
  return out;
}

export function toFormJs(form: FormSpec, formId: string, target: ExecutionTarget = 'none'): FormJsResult {
  const losses = new Set<string>();
  const byKey = new Map(form.fields.map((f) => [f.key, f]));
  const items: { component: Json; columns: number }[] = [];
  if (form.title) items.push({ component: { id: 'Field_title', type: 'text', text: `# ${form.title}` }, columns: GRID });
  if (form.description) items.push({ component: { id: 'Field_description', type: 'text', text: form.description }, columns: GRID });
  for (const field of form.fields) {
    const component = fieldComponent(field, losses);
    if (field.showIf) {
      if (!byKey.has(field.showIf.field)) losses.add('A condition on a field that no longer exists is dropped');
      else component.conditional = { hide: hideExpr(field.showIf, byKey) };
    }
    const layoutKind = field.kind === 'section' || field.kind === 'divider' || field.kind === 'info';
    items.push({ component, columns: layoutKind ? GRID : widthOf(field, form) });
  }
  items.push({
    component: { id: 'Field_submit', type: 'button', action: 'submit', label: form.submitLabel || 'Submit' },
    columns: GRID,
  });
  const schema: Json = {
    schemaVersion: form.fields.some((f) => f.kind === 'file')
      ? FORM_JS_FILE_SCHEMA_VERSION
      : FORM_JS_SCHEMA_VERSION,
    type: 'default',
    id: formId,
    components: withLayout(items),
    ...(target === 'c8'
      ? { executionPlatform: 'Camunda Cloud', executionPlatformVersion: '8.8.0' }
      : target === 'c7'
        ? { executionPlatform: 'Camunda Platform', executionPlatformVersion: '7.22.0' }
        : {}),
  };
  return { schema, losses: [...losses] };
}
