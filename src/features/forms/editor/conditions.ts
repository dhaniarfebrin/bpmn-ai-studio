import { isLayoutKind, type Cond, type Field } from '@/lib/forms/formSpec';

/** What a condition compares: the type of value its source field holds. */
export type CondType = 'text' | 'number' | 'date' | 'boolean' | 'choice';
type Op = Cond['op'];

export function condTypeOf(field: Field): CondType {
  switch (field.kind) {
    case 'number':
    case 'currency':
      return 'number';
    case 'date':
      return 'date';
    case 'boolean':
      return 'boolean';
    case 'select':
    case 'radio':
    case 'checklist':
      return 'choice';
    default:
      return 'text';
  }
}

const OPS: Record<CondType, readonly Op[]> = {
  text: ['eq', 'neq', 'filled', 'empty'],
  number: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'filled', 'empty'],
  date: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'filled', 'empty'],
  boolean: ['eq', 'filled', 'empty'],
  choice: ['eq', 'neq', 'in', 'filled', 'empty'],
};

export const opsFor = (field: Field): readonly Op[] => OPS[condTypeOf(field)];

/** Fields another field can depend on: anything that holds a value, not itself. */
export const conditionSources = (fields: readonly Field[], self: Field): Field[] =>
  fields.filter((f) => f.id !== self.id && !isLayoutKind(f.kind));

const isoToday = (): string => new Date().toISOString().slice(0, 10);

/** A value that makes the op valid right away, so choosing a field or an operator never leaves a half-made condition. */
export function defaultCondValue(source: Field, op: Op): Cond['value'] {
  if (op === 'filled' || op === 'empty') return undefined;
  const type = condTypeOf(source);
  const first = source.options?.[0]?.value;
  if (op === 'in') return first !== undefined ? [first] : [];
  switch (type) {
    case 'boolean':
      return true;
    case 'number':
      return 0;
    case 'date':
      return isoToday();
    case 'choice':
      return first ?? '';
    default:
      return '';
  }
}

/** The condition for `source` and `op`, keeping the old value when it still fits the new op. */
export function buildCond(source: Field, op: Op, previous?: Cond): Cond {
  const keep =
    previous && previous.field === source.key && previous.value !== undefined
      ? (op === 'in') === Array.isArray(previous.value) && op !== 'filled' && op !== 'empty'
      : false;
  const value = keep ? previous!.value : defaultCondValue(source, op);
  return value === undefined ? { field: source.key, op } : { field: source.key, op, value };
}
