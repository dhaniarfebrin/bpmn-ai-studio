import { z } from 'zod';

/**
 * FormSpec v1: one small, versioned schema shared by the AI contract, the manual editor,
 * the preview renderer and (later) the form-js export. A form belongs to one BPMN User Task
 * and is stored in a sidecar, never in the RichGraph.
 */

export const FORM_SCHEMA_VERSION = 1;

/** camelCase English; the key is the variable name an engine would see. */
export const KEY_RE = /^[a-z][A-Za-z0-9]{0,39}$/;
const DATE_BOUND_RE = /^(today([+-]\d{1,4})?|\d{4}-\d{2}-\d{2})$/;
const ACCEPT_RE = /^(pdf|image|word|excel|\.[a-z0-9]{1,8})$/;

export const FORM_LIMITS = {
  /** Per form written by the AI. */
  aiFields: 25,
  /** Per form in storage and in the editor. */
  fields: 100,
  variables: 80,
  options: 30,
  key: 40,
  optionValue: 40,
  label: 80,
  help: 120,
  placeholder: 80,
  affix: 12,
  text: 500,
  title: 80,
  description: 300,
  submitLabel: 30,
  pattern: 200,
  patternMessage: 120,
  defaultText: 200,
} as const;

export const FIELD_KINDS = [
  'text',
  'textarea',
  'number',
  'currency',
  'date',
  'boolean',
  'select',
  'radio',
  'checklist',
  'file',
  'display',
  'section',
  'divider',
  'info',
] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];

export const CHOICE_KINDS = ['select', 'radio', 'checklist'] as const;
export const LAYOUT_KINDS = ['section', 'divider', 'info'] as const;
/** Kinds that collect a value from the person filling the form. */
export const INPUT_KINDS = [
  'text',
  'textarea',
  'number',
  'currency',
  'date',
  'boolean',
  'select',
  'radio',
  'checklist',
  'file',
] as const;

export const isChoiceKind = (kind: FieldKind): boolean =>
  (CHOICE_KINDS as readonly string[]).includes(kind);
export const isLayoutKind = (kind: FieldKind): boolean =>
  (LAYOUT_KINDS as readonly string[]).includes(kind);
export const isInputKind = (kind: FieldKind): boolean =>
  (INPUT_KINDS as readonly string[]).includes(kind);

export const COND_OPS = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'filled', 'empty'] as const;
export const WIDTHS = ['full', 'half', 'third'] as const;
export const TEXT_FORMATS = ['email', 'phone', 'url'] as const;
/** Regex presets the AI may pick. Custom regex comes only from the user. */
export const PATTERN_PRESETS = ['email', 'phoneId', 'nik', 'postalCodeId', 'npwp'] as const;
export const VARIABLE_TYPES = ['text', 'number', 'date', 'boolean', 'enum'] as const;
export type VariableType = (typeof VARIABLE_TYPES)[number];

const OptionSchema = z.strictObject({
  value: z.string().min(1).max(FORM_LIMITS.optionValue),
  label: z.string().min(1).max(FORM_LIMITS.label),
});
export type FieldOption = z.infer<typeof OptionSchema>;

const CondValueSchema = z.union([
  z.string().max(FORM_LIMITS.defaultText),
  z.number(),
  z.boolean(),
  z.array(z.union([z.string().max(FORM_LIMITS.defaultText), z.number()])).max(FORM_LIMITS.options),
]);

export const CondSchema = z
  .strictObject({
    field: z.string().regex(KEY_RE),
    op: z.enum(COND_OPS),
    value: CondValueSchema.optional(),
  })
  .superRefine((c, ctx) => {
    if (c.op === 'in' && !Array.isArray(c.value))
      ctx.addIssue({ code: 'custom', message: 'op "in" needs a list value', path: ['value'] });
    else if (
      c.op !== 'in' &&
      c.op !== 'filled' &&
      c.op !== 'empty' &&
      (c.value === undefined || Array.isArray(c.value))
    )
      ctx.addIssue({
        code: 'custom',
        message: `op "${c.op}" needs a single value`,
        path: ['value'],
      });
  });
export type Cond = z.infer<typeof CondSchema>;

const rulesShape = {
  minLength: z.int().min(0).max(5000).optional(),
  maxLength: z.int().min(0).max(5000).optional(),
  preset: z.enum(PATTERN_PRESETS).optional(),
  pattern: z.string().max(FORM_LIMITS.pattern).optional(),
  patternMessage: z.string().max(FORM_LIMITS.patternMessage).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().positive().optional(),
  decimals: z.int().min(0).max(6).optional(),
  /** `today`, `today+7`, `today-3` or an ISO date. */
  dateMin: z.string().regex(DATE_BOUND_RE).optional(),
  dateMax: z.string().regex(DATE_BOUND_RE).optional(),
  disallowPast: z.boolean().optional(),
  accept: z.array(z.string().regex(ACCEPT_RE)).max(8).optional(),
  maxSizeMb: z.number().positive().max(100).optional(),
  multiple: z.boolean().optional(),
};
const RulesSchema = z.strictObject(rulesShape);
const AiRulesSchema = RulesSchema.omit({ pattern: true, patternMessage: true });
export type FieldRules = z.infer<typeof RulesSchema>;
export type RuleKey = keyof FieldRules;

const fieldShape = {
  key: z.string().regex(KEY_RE),
  kind: z.enum(FIELD_KINDS),
  label: z.string().max(FORM_LIMITS.label),
  required: z.boolean().optional(),
  readOnly: z.boolean().optional(),
  help: z.string().max(FORM_LIMITS.help).optional(),
  placeholder: z.string().max(FORM_LIMITS.placeholder).optional(),
  defaultValue: z
    .union([
      z.string().max(FORM_LIMITS.defaultText),
      z.number(),
      z.boolean(),
      z.array(z.string().max(FORM_LIMITS.optionValue)).max(FORM_LIMITS.options),
    ])
    .optional(),
  width: z.enum(WIDTHS).optional(),
  prefix: z.string().max(FORM_LIMITS.affix).optional(),
  suffix: z.string().max(FORM_LIMITS.affix).optional(),
  format: z.enum(TEXT_FORMATS).optional(),
  rules: RulesSchema.optional(),
  options: z.array(OptionSchema).max(FORM_LIMITS.options).optional(),
  searchable: z.boolean().optional(),
  rows: z.union([z.literal(3), z.literal(5), z.literal(8)]).optional(),
  appearance: z.enum(['buttons', 'checkbox']).optional(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .optional(),
  locale: z
    .string()
    .regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/)
    .max(16)
    .optional(),
  /** `display` only: the earlier User Task that collected the value. */
  sourceTaskId: z.string().min(1).max(200).optional(),
  /** `info` only: the static text. */
  text: z.string().max(FORM_LIMITS.text).optional(),
  tone: z.enum(['neutral', 'info', 'warning']).optional(),
  showIf: CondSchema.optional(),
};

type FieldBase = z.infer<z.ZodObject<typeof fieldShape, z.core.$strict>>;

/** Copy of `obj` without `keys`. */
export function omitKeys<T extends object>(
  obj: T,
  keys: readonly string[]
): Record<string, unknown> {
  return Object.fromEntries(Object.entries(obj).filter(([k]) => !keys.includes(k)));
}

const UNIVERSAL_PROPS = ['id', 'origin', 'edited', 'key', 'kind', 'label', 'width', 'showIf'];
const COMMON_INPUT = ['required', 'readOnly', 'help'];

/** Props each kind may carry besides the universal ones. Everything else is rejected, stripped or pruned. */
const KIND_PROPS: Record<FieldKind, readonly string[]> = {
  text: [...COMMON_INPUT, 'defaultValue', 'placeholder', 'prefix', 'suffix', 'format', 'rules'],
  textarea: [...COMMON_INPUT, 'defaultValue', 'placeholder', 'rows', 'rules'],
  number: [...COMMON_INPUT, 'defaultValue', 'placeholder', 'prefix', 'suffix', 'rules'],
  currency: [...COMMON_INPUT, 'defaultValue', 'placeholder', 'currency', 'locale', 'rules'],
  date: [...COMMON_INPUT, 'defaultValue', 'placeholder', 'rules'],
  boolean: [...COMMON_INPUT, 'defaultValue', 'appearance'],
  select: [...COMMON_INPUT, 'defaultValue', 'placeholder', 'options', 'searchable'],
  radio: [...COMMON_INPUT, 'defaultValue', 'options'],
  checklist: [...COMMON_INPUT, 'defaultValue', 'options'],
  file: [...COMMON_INPUT, 'rules'],
  display: ['help', 'sourceTaskId'],
  section: ['help'],
  divider: [],
  info: ['text', 'tone'],
};

const KIND_RULES: Record<FieldKind, readonly RuleKey[]> = {
  text: ['minLength', 'maxLength', 'preset', 'pattern', 'patternMessage'],
  textarea: ['minLength', 'maxLength'],
  number: ['min', 'max', 'step', 'decimals'],
  currency: ['min', 'max', 'decimals'],
  date: ['dateMin', 'dateMax', 'disallowPast'],
  boolean: [],
  select: [],
  radio: [],
  checklist: [],
  file: ['accept', 'maxSizeMb', 'multiple'],
  display: [],
  section: [],
  divider: [],
  info: [],
};

export const allowedProps = (kind: FieldKind): readonly string[] => [
  ...UNIVERSAL_PROPS,
  ...KIND_PROPS[kind],
];
export const allowedRules = (kind: FieldKind): readonly RuleKey[] => KIND_RULES[kind];

function fieldChecks(f: FieldBase, ctx: z.RefinementCtx): void {
  const issue = (message: string, path: (string | number)[]) =>
    ctx.addIssue({ code: 'custom', message, path });
  if (f.label.trim() === '' && f.kind !== 'divider' && f.kind !== 'info')
    issue('label is required', ['label']);
  if (f.kind === 'info' && !f.text?.trim()) issue('info needs text', ['text']);

  const allowed = allowedProps(f.kind);
  for (const [prop, value] of Object.entries(f))
    if (value !== undefined && !allowed.includes(prop))
      issue(`${prop} is not valid for kind ${f.kind}`, [prop]);
  if (f.rules) {
    const rules = allowedRules(f.kind);
    for (const [rule, value] of Object.entries(f.rules))
      if (value !== undefined && !(rules as readonly string[]).includes(rule))
        issue(`rules.${rule} is not valid for kind ${f.kind}`, ['rules', rule]);
  }

  if (isChoiceKind(f.kind)) {
    if (!f.options?.length) issue(`${f.kind} needs options`, ['options']);
    else if (new Set(f.options.map((o) => o.value)).size !== f.options.length)
      issue('option values must be unique', ['options']);
  }
}

/** Field as the AI writes it: no id, origin or edited flag; no read-only, no custom regex. */
export const AiFieldSchema = z
  .strictObject({ ...fieldShape, rules: AiRulesSchema.optional() })
  .omit({ readOnly: true })
  .superRefine(fieldChecks);
export type AiField = z.infer<typeof AiFieldSchema>;

/** Field as stored and edited. `id` is stable and made by code; the model never writes it. */
export const FieldSchema = z
  .strictObject({
    ...fieldShape,
    id: z.string().min(1).max(64),
    origin: z.enum(['ai', 'user']),
    /** Set by every editor op on an AI field; regenerate keeps these as written. */
    edited: z.literal(true).optional(),
  })
  .superRefine(fieldChecks);
export type Field = z.infer<typeof FieldSchema>;

export const FormMetaSchema = z.strictObject({
  generatedAt: z.number().int().nonnegative().optional(),
  model: z.string().max(100).optional(),
  contextHash: z.string().max(100).optional(),
  locked: z.boolean().optional(),
});
export type FormMeta = z.infer<typeof FormMetaSchema>;

const formShape = {
  schemaVersion: z.literal(FORM_SCHEMA_VERSION),
  taskId: z.string().min(1).max(200),
  title: z.string().max(FORM_LIMITS.title).optional(),
  description: z.string().max(FORM_LIMITS.description).optional(),
  submitLabel: z.string().max(FORM_LIMITS.submitLabel).optional(),
  /** Default column count (1 or 2); a field's own `width` wins. */
  columns: z.union([z.literal(1), z.literal(2)]).optional(),
  meta: FormMetaSchema,
};

export const FormHeadSchema = z.strictObject(formShape);

export const FormSpecSchema = z
  .strictObject({ ...formShape, fields: z.array(FieldSchema).max(FORM_LIMITS.fields) })
  .superRefine((form, ctx) => {
    const ids = new Set<string>();
    const keys = new Set<string>();
    form.fields.forEach((f, i) => {
      if (ids.has(f.id))
        ctx.addIssue({
          code: 'custom',
          message: `duplicate id ${f.id}`,
          path: ['fields', i, 'id'],
        });
      if (keys.has(f.key))
        ctx.addIssue({
          code: 'custom',
          message: `duplicate key ${f.key}`,
          path: ['fields', i, 'key'],
        });
      ids.add(f.id);
      keys.add(f.key);
    });
  });
export type FormSpec = z.infer<typeof FormSpecSchema>;

/**
 * AI contract: one form per User Task. The shared dictionary (`variables`) is derived from the fields
 * in code; a reply may still carry one (older replies, other prompts) and it is read, never required.
 */
export const AiVariableSchema = z.strictObject({
  key: z.string().regex(KEY_RE),
  type: z.enum(VARIABLE_TYPES),
  label: z.string().min(1).max(FORM_LIMITS.label),
  options: z.array(OptionSchema).max(FORM_LIMITS.options).optional(),
});
export type AiVariable = z.infer<typeof AiVariableSchema>;

export const AiTaskFormSchema = z.strictObject({
  taskId: z.string().min(1).max(200),
  fields: z.array(AiFieldSchema).min(1).max(FORM_LIMITS.aiFields),
});
export type AiTaskForm = z.infer<typeof AiTaskFormSchema>;

export const AiFormsResultSchema = z.strictObject({
  variables: z.array(AiVariableSchema).max(FORM_LIMITS.variables).optional(),
  forms: z.array(AiTaskFormSchema),
});
export type AiFormsResult = z.infer<typeof AiFormsResultSchema>;

/** Variable type a field produces, or null when it produces none (layout kinds, display copies). */
export function variableTypeOf(kind: FieldKind): VariableType | 'file' | 'list' | null {
  switch (kind) {
    case 'text':
    case 'textarea':
      return 'text';
    case 'number':
    case 'currency':
      return 'number';
    case 'date':
      return 'date';
    case 'boolean':
      return 'boolean';
    case 'select':
    case 'radio':
      return 'enum';
    case 'checklist':
      return 'list';
    case 'file':
      return 'file';
    default:
      return null;
  }
}

export function isValidKey(key: string): boolean {
  return KEY_RE.test(key);
}

/** camelCase key from any label: `Start date` -> `startDate`, `start_date` -> `startDate`. Never empty. */
export function keyFromLabel(label: string, fallback = 'field'): string {
  const ascii = label.normalize('NFKD').replace(/[̀-ͯ]/g, '');
  const words = ascii.split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (words.length === 0) return fallback;
  const [first, ...rest] = words;
  const head =
    first === first.toUpperCase() ? first.toLowerCase() : first[0].toLowerCase() + first.slice(1);
  let key = head + rest.map((w) => w[0].toUpperCase() + w.slice(1)).join('');
  if (!/^[a-z]/.test(key)) key = `${fallback}${key[0].toUpperCase()}${key.slice(1)}`;
  return key.slice(0, FORM_LIMITS.key);
}

/** `base` if free, else `base2`, `base3`, ... (kept within the key length limit). */
export function uniqueKey(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = String(n);
    const candidate = base.slice(0, FORM_LIMITS.key - suffix.length) + suffix;
    if (!taken.has(candidate)) return candidate;
  }
}

export function newFieldId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

export function createFormSpec(
  taskId: string,
  init: Partial<Omit<FormSpec, 'schemaVersion' | 'taskId'>> = {}
): FormSpec {
  return { fields: [], meta: {}, ...init, schemaVersion: FORM_SCHEMA_VERSION, taskId };
}

export interface FromAiOptions {
  newId?: () => string;
  /** Epoch ms stamped into `meta.generatedAt`. */
  now?: number;
  model?: string;
  contextHash?: string;
}

/** Turn a validated AI form into a stored FormSpec: ids by code, origin `ai`, no edits yet. */
export function specFromAi(form: AiTaskForm, opts: FromAiOptions = {}): FormSpec {
  const newId = opts.newId ?? newFieldId;
  const meta: FormMeta = {};
  if (opts.now !== undefined) meta.generatedAt = opts.now;
  if (opts.model) meta.model = opts.model;
  if (opts.contextHash) meta.contextHash = opts.contextHash;
  return createFormSpec(form.taskId, {
    fields: form.fields.map((f) => ({ ...f, id: newId(), origin: 'ai' as const })),
    meta,
  });
}
