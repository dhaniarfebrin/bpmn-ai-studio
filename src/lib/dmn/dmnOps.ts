import { z } from 'zod';

/**
 * The closed op vocabulary the model uses to change decisions. Ops name things by id: decisions,
 * rule rows, input and output columns and input data are the same ids the `[DMN]` projection shows,
 * so a selection in the UI can target them later. Ops only describe a change; `dmnApply.ts` runs
 * them. `clarify` and `unsupported` are replies, not changes.
 */

export const DMN_OP_LIMITS = {
  ops: 60,
  name: 200,
  cell: 500,
  text: 2000,
  columns: 20,
  rules: 200,
  type: 60,
  values: 40,
} as const;

export const HIT_POLICIES = ['UNIQUE', 'FIRST', 'PRIORITY', 'ANY', 'COLLECT', 'RULE ORDER', 'OUTPUT ORDER'] as const;
export const AGGREGATIONS = ['SUM', 'MIN', 'MAX', 'COUNT'] as const;

// "first", "rule_order" and "Collect" are what a model writes; the schema reads them as the DMN value.
const upperEnum = <const T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? value.trim().replace(/[_-]+/g, ' ').toUpperCase() : value),
    z.enum(values),
  );

const name = z.string().trim().min(1).max(DMN_OP_LIMITS.name);
const optionalName = z.string().trim().max(DMN_OP_LIMITS.name).optional();
const cell = z.string().max(DMN_OP_LIMITS.cell);
const typeRef = z.string().trim().max(DMN_OP_LIMITS.type);
const id = z.string().trim().min(1).max(DMN_OP_LIMITS.name);
const index = z.number().int().min(0).max(10_000);

const InputSpecSchema = z.object({ label: optionalName, expr: z.string().trim().min(1).max(DMN_OP_LIMITS.cell), type: typeRef.optional() });
// The allowed values of an output column, highest priority first; PRIORITY and OUTPUT ORDER rank by them.
const outputValues = z.array(cell).max(DMN_OP_LIMITS.values);
const OutputSpecSchema = z.object({ label: optionalName, name: optionalName, type: typeRef.optional(), values: outputValues.optional() });
const RuleSpecSchema = z.object({
  when: z.array(cell).max(DMN_OP_LIMITS.columns),
  then: z.array(cell).max(DMN_OP_LIMITS.columns),
  note: z.string().max(DMN_OP_LIMITS.text).optional(),
});

export const TableSpecSchema = z.object({
  hitPolicy: upperEnum(HIT_POLICIES).optional(),
  aggregation: upperEnum(AGGREGATIONS).optional(),
  inputs: z.array(InputSpecSchema).max(DMN_OP_LIMITS.columns),
  outputs: z.array(OutputSpecSchema).min(1).max(DMN_OP_LIMITS.columns),
  rules: z.array(RuleSpecSchema).max(DMN_OP_LIMITS.rules),
});

export const LiteralSpecSchema = z.object({
  text: z.string().max(DMN_OP_LIMITS.text),
  type: typeRef.optional(),
  variable: optionalName,
});

const RequiresSchema = z.object({
  decisions: z.array(id).max(DMN_OP_LIMITS.columns).optional(),
  inputs: z.array(id).max(DMN_OP_LIMITS.columns).optional(),
});

const CellSchema = z.object({ column: id, text: cell });

export const DmnOpSchema = z.discriminatedUnion('op', [
  z
    .object({
      op: z.literal('addDecision'),
      key: z.string().trim().min(1).max(DMN_OP_LIMITS.name).optional(),
      name,
      table: TableSpecSchema.optional(),
      literal: LiteralSpecSchema.optional(),
      requires: RequiresSchema.optional(),
    })
    .refine((op) => (op.table === undefined) !== (op.literal === undefined), {
      message: 'give either table or literal',
    }),
  z.object({ op: z.literal('renameDecision'), id, name }),
  z.object({ op: z.literal('removeDecision'), id }),
  z.object({
    op: z.literal('setHitPolicy'),
    decisionId: id,
    hitPolicy: upperEnum(HIT_POLICIES),
    aggregation: upperEnum(AGGREGATIONS).optional(),
  }),
  z.object({ op: z.literal('addInput'), decisionId: id, at: index.optional(), ...InputSpecSchema.shape }),
  z.object({
    op: z.literal('updateInput'),
    id,
    label: optionalName,
    expr: z.string().trim().min(1).max(DMN_OP_LIMITS.cell).optional(),
    type: typeRef.optional(),
  }),
  z.object({ op: z.literal('removeInput'), id }),
  z.object({ op: z.literal('addOutput'), decisionId: id, at: index.optional(), ...OutputSpecSchema.shape }),
  z.object({
    op: z.literal('updateOutput'),
    id,
    label: optionalName,
    name: optionalName,
    type: typeRef.optional(),
    /** `[]` clears the values. */
    values: outputValues.optional(),
  }),
  z.object({ op: z.literal('removeOutput'), id }),
  z.object({ op: z.literal('addRule'), decisionId: id, at: index.optional(), ...RuleSpecSchema.shape }),
  z
    .object({
      op: z.literal('updateRule'),
      id,
      when: z.array(cell).max(DMN_OP_LIMITS.columns).optional(),
      then: z.array(cell).max(DMN_OP_LIMITS.columns).optional(),
      /** Single cells, addressed by the input or output column id. */
      cells: z.array(CellSchema).max(DMN_OP_LIMITS.columns * 2).optional(),
      note: z.string().max(DMN_OP_LIMITS.text).optional(),
    })
    .refine((op) => [op.when, op.then, op.cells, op.note].some((value) => value !== undefined), {
      message: 'nothing to change',
    }),
  z.object({ op: z.literal('removeRule'), id }),
  z.object({ op: z.literal('moveRule'), id, to: index }),
  z.object({
    op: z.literal('setLiteral'),
    decisionId: id,
    text: z.string().max(DMN_OP_LIMITS.text),
    type: typeRef.optional(),
    variable: optionalName,
  }),
  z.object({ op: z.literal('addInputData'), key: z.string().trim().min(1).max(DMN_OP_LIMITS.name).optional(), name, type: typeRef.optional() }),
  z.object({ op: z.literal('removeInputData'), id }),
  z.object({ op: z.literal('addRequirement'), decisionId: id, requiredId: id }),
  z.object({ op: z.literal('removeRequirement'), decisionId: id, requiredId: id }),
  z.object({
    op: z.literal('clarify'),
    question: z.string().trim().min(1).max(DMN_OP_LIMITS.text),
    options: z.array(z.string().trim().min(1).max(DMN_OP_LIMITS.name)).max(8).optional(),
  }),
  z.object({ op: z.literal('unsupported'), reason: z.string().trim().min(1).max(DMN_OP_LIMITS.text) }),
]);

export const DmnOpsSchema = z.array(DmnOpSchema).max(DMN_OP_LIMITS.ops);

export type DmnOp = z.infer<typeof DmnOpSchema>;
export type DmnOpName = DmnOp['op'];
export type TableSpec = z.infer<typeof TableSpecSchema>;
export type LiteralSpec = z.infer<typeof LiteralSpecSchema>;

/** `clarify` and `unsupported` change nothing; every other op does. */
export const isMutatingOp = (op: DmnOp): boolean => op.op !== 'clarify' && op.op !== 'unsupported';

export type ParsedOps = { ok: true; ops: DmnOp[] } | { ok: false; error: string };

/** Checks model output against the vocabulary; the error names the first problems, short enough to send back to the model. */
export function parseDmnOps(value: unknown): ParsedOps {
  const parsed = DmnOpsSchema.safeParse(value);
  if (parsed.success) return { ok: true, ops: parsed.data };
  const lines = parsed.error.issues
    .slice(0, 5)
    .map((issue) => `${issue.path.join('.') || 'ops'}: ${issue.message}`.slice(0, 200));
  return { ok: false, error: lines.join('\n') };
}
