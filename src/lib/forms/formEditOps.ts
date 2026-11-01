import { z } from 'zod';
import { COND_OPS, FIELD_KINDS, FORM_LIMITS, TEXT_FORMATS, WIDTHS } from './formSpec';

/**
 * The closed op vocabulary the model uses to change forms. Ops name forms and fields by the short
 * aliases of the `[FORM]` view (`t1`, `f2`); `formEditApply.ts` maps them back and runs the pure
 * `formOps`. `clarify` and `unsupported` are replies, not changes. Replies are read tolerantly:
 * "yes" is true, an option is a label or `{label}`.
 */

export const FORM_EDIT_LIMITS = {
  ops: 40,
  alias: 40,
  text: 500,
  question: 2000,
  option: FORM_LIMITS.label,
} as const;

export const CLEARABLE = ['help', 'placeholder', 'format', 'rules', 'defaultValue'] as const;

const alias = z.string().trim().min(1).max(FORM_EDIT_LIMITS.alias);
const text = z.string().max(FORM_EDIT_LIMITS.text);
const label = z.string().trim().max(FORM_EDIT_LIMITS.text);

const bool = z.preprocess((value) => {
  if (typeof value !== 'string') return value;
  const word = value.trim().toLowerCase();
  if (word === 'true' || word === 'yes' || word === 'ya') return true;
  if (word === 'false' || word === 'no' || word === 'tidak') return false;
  return value;
}, z.boolean());

// Labels only; the app keeps the stored value of a label that is unchanged and makes one for a new label.
const options = z
  .array(
    z.union([
      z.string().trim().min(1).max(FORM_EDIT_LIMITS.option),
      z.object({ label: z.string().trim().min(1).max(FORM_EDIT_LIMITS.option) }),
    ])
  )
  .max(FORM_LIMITS.options)
  .transform((list) => list.map((option) => (typeof option === 'string' ? option : option.label)));

const CondSchema = z.object({
  field: alias,
  op: z.enum(COND_OPS),
  value: z
    .union([z.string(), z.number(), z.boolean(), z.array(z.union([z.string(), z.number()]))])
    .optional(),
});

// `display` copies a field from an earlier task and is not in this round.
const kind = z.enum(FIELD_KINDS).exclude(['display']);

export const FormEditOpSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('addField'),
    form: alias,
    kind,
    label: label.optional(),
    after: alias.optional(),
    required: bool.optional(),
    options: options.optional(),
    help: text.optional(),
    placeholder: text.optional(),
    format: z.enum(TEXT_FORMATS).optional(),
    width: z.enum(WIDTHS).optional(),
    key: z.string().trim().max(FORM_EDIT_LIMITS.text).optional(),
    text: text.optional(),
    showIf: CondSchema.optional(),
  }),
  z
    .object({
      op: z.literal('updateField'),
      id: alias,
      label: label.optional(),
      required: bool.optional(),
      help: text.optional(),
      placeholder: text.optional(),
      options: options.optional(),
      format: z.enum(TEXT_FORMATS).optional(),
      width: z.enum(WIDTHS).optional(),
      key: z.string().trim().max(FORM_EDIT_LIMITS.text).optional(),
      text: text.optional(),
      rules: z.record(z.string(), z.unknown()).optional(),
      clear: z.array(z.enum(CLEARABLE)).max(CLEARABLE.length).optional(),
    })
    .refine(
      (op) =>
        Object.entries(op).some(
          ([name, value]) => name !== 'op' && name !== 'id' && value !== undefined
        ),
      {
        message: 'nothing to change',
      }
    ),
  z.object({ op: z.literal('changeKind'), id: alias, kind, options: options.optional() }),
  z.object({ op: z.literal('removeField'), id: alias }),
  z
    .object({
      op: z.literal('moveField'),
      id: alias,
      after: alias.optional(),
      before: alias.optional(),
    })
    .refine((op) => (op.after === undefined) !== (op.before === undefined), {
      message: 'give exactly one of after and before',
    }),
  z.object({ op: z.literal('setCondition'), id: alias, when: CondSchema.nullable() }),
  z
    .object({
      op: z.literal('updateForm'),
      form: alias,
      title: z
        .string()
        .max(FORM_LIMITS.title * 2)
        .optional(),
      description: z
        .string()
        .max(FORM_LIMITS.description * 2)
        .optional(),
      submitLabel: z
        .string()
        .max(FORM_LIMITS.submitLabel * 2)
        .optional(),
      columns: z
        .preprocess(
          (value) => (typeof value === 'string' ? Number(value) : value),
          z.union([z.literal(1), z.literal(2)])
        )
        .optional(),
    })
    .refine(
      (op) =>
        [op.title, op.description, op.submitLabel, op.columns].some((value) => value !== undefined),
      { message: 'nothing to change' }
    ),
  z.object({
    op: z.literal('clarify'),
    question: z.string().trim().min(1).max(FORM_EDIT_LIMITS.question),
    options: z.array(z.string().trim().min(1).max(FORM_EDIT_LIMITS.option)).max(8).optional(),
  }),
  z.object({
    op: z.literal('unsupported'),
    reason: z.string().trim().min(1).max(FORM_EDIT_LIMITS.question),
  }),
]);

export const FormEditOpsSchema = z.array(FormEditOpSchema).max(FORM_EDIT_LIMITS.ops);

export type FormEditOp = z.infer<typeof FormEditOpSchema>;
export type FormEditOpName = FormEditOp['op'];
export type EditCond = z.infer<typeof CondSchema>;

/** `clarify` and `unsupported` change nothing; every other op does. */
export const isMutatingOp = (op: FormEditOp): boolean =>
  op.op !== 'clarify' && op.op !== 'unsupported';

export type ParsedFormOps = { ok: true; ops: FormEditOp[] } | { ok: false; error: string };

/** Checks model output against the vocabulary; the error names the first problems, short enough to send back to the model. */
export function parseFormEditOps(value: unknown): ParsedFormOps {
  const parsed = FormEditOpsSchema.safeParse(value);
  if (parsed.success) return { ok: true, ops: parsed.data };
  const lines = parsed.error.issues
    .slice(0, 5)
    .map((issue) => `${issue.path.join('.') || 'ops'}: ${issue.message}`.slice(0, 200));
  return { ok: false, error: lines.join('\n') };
}
