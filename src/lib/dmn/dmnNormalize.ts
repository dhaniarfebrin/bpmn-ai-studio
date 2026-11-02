import { ncNameFromText } from './dmnIds';
import type { DmnElement } from './dmnModdle';
import type { DmnOp } from './dmnOps';
import { projectDmn } from './dmnProject';

/**
 * Lossless repair of the cells in model-written ops, before they are applied. It fixes what a model
 * gets wrong most: a leading "=", an empty input cell, a bare word in a string column. Every fix is
 * reported; an op with nothing to fix comes back as the same object. It reads the current tree and
 * follows the batch (new decisions, added columns) to know each column's type.
 */

export type NormalizeCode = 'quoted' | 'dash' | 'stripEq';

export interface NormalizeDiagnostic {
  code: NormalizeCode;
  opIndex: number;
  /** The cell text before the fix. */
  text: string;
}

export interface NormalizeResult {
  ops: DmnOp[];
  diagnostics: NormalizeDiagnostic[];
}

interface Column {
  id?: string;
  type?: string;
}

interface Shape {
  inputs: Column[];
  outputs: Column[];
}

const FEEL_WORDS = new Set([
  'true', 'false', 'null', 'not', 'and', 'or', 'if', 'then', 'else', 'for', 'in', 'some', 'every', 'satisfies',
  'return', 'instance', 'of', 'between', 'function', 'context', 'list', 'string', 'number', 'boolean', 'date', 'time',
]);

// Letters, digits, spaces, "_" and "-" only: no operator, quote, bracket, dot or comma.
const BARE_WORD = /^[\p{L}_][\p{L}\p{N}_ -]*$/u;

const stripEquals = (cell: string) => {
  const match = /^\s*=\s*(?!=)(\S[\s\S]*)$/.exec(cell);
  return match ? match[1] : cell;
};

class Normalizer {
  readonly diagnostics: NormalizeDiagnostic[] = [];
  private readonly shapes = new Map<string, Shape>();
  private readonly rules = new Map<string, string>();
  private readonly names = new Set<string>();
  private opIndex = 0;

  constructor(definitions: DmnElement) {
    const projection = projectDmn(definitions, 'none');
    for (const input of projection.inputData) this.know(input.name);
    for (const decision of projection.decisions) {
      this.know(decision.name);
      this.know(decision.literal?.variable);
      if (!decision.table) continue;
      this.shapes.set(decision.id, {
        inputs: decision.table.inputs.map((input) => ({ id: input.id, type: input.type })),
        outputs: decision.table.outputs.map((output) => ({ id: output.id, type: output.type })),
      });
      for (const input of decision.table.inputs) {
        this.know(input.expr);
        this.know(input.label);
      }
      for (const output of decision.table.outputs) this.know(output.name);
      for (const rule of decision.table.rules) this.rules.set(rule.id, decision.id);
    }
  }

  private know(name: string | undefined) {
    if (name) this.names.add(name.trim());
  }

  private note(code: NormalizeCode, original: string) {
    this.diagnostics.push({ code, opIndex: this.opIndex, text: original });
  }

  private quote(cell: string, kind: 'input' | 'output', type: string | undefined): string {
    if (type !== 'string') return cell;
    const tokens = kind === 'input' ? cell.split(',').map((token) => token.trim()) : [cell.trim()];
    const bare = (token: string) => BARE_WORD.test(token) && !FEEL_WORDS.has(token.toLowerCase()) && !this.names.has(token);
    if (!tokens.every(bare)) return cell;
    return tokens.map((token) => `"${token}"`).join(', ');
  }

  cell(cell: string, kind: 'input' | 'output', type: string | undefined): string {
    let value = cell;
    const withoutEquals = stripEquals(value);
    if (withoutEquals !== value) {
      this.note('stripEq', cell);
      value = withoutEquals;
    }
    if (kind === 'input' && value.trim() === '') {
      if (value !== '-') this.note('dash', cell);
      return '-';
    }
    const quoted = this.quote(value, kind, type);
    if (quoted !== value) this.note('quoted', cell);
    return quoted;
  }

  // Values of an output column are quoted like its cells; a changed list is a new array.
  private values(values: string[] | undefined, type: string | undefined): string[] | undefined {
    if (!values) return values;
    const fixed = values.map((value) => this.cell(value, 'output', type));
    return fixed.every((value, index) => value === values[index]) ? values : fixed;
  }

  private cells(values: string[], columns: Column[], kind: 'input' | 'output'): string[] {
    const fixed = values.map((value, index) => this.cell(value, kind, columns[index]?.type));
    return fixed.every((value, index) => value === values[index]) ? values : fixed;
  }

  private expression(text: string): string {
    const value = stripEquals(text);
    if (value !== text) this.note('stripEq', text);
    return value;
  }

  private learnTable(decisionId: string, shape: Shape) {
    this.shapes.set(decisionId, shape);
  }

  run(ops: DmnOp[]): DmnOp[] {
    return ops.map((op, index) => {
      this.opIndex = index;
      return this.op(op);
    });
  }

  private same<T extends object>(before: T, after: T): T {
    return (Object.keys(after) as (keyof T)[]).every((key) => after[key] === before[key]) ? before : after;
  }

  private op(op: DmnOp): DmnOp {
    switch (op.op) {
      case 'addDecision': {
        this.know(op.name);
        if (op.literal) {
          const text = this.expression(op.literal.text);
          return text === op.literal.text ? op : { ...op, literal: { ...op.literal, text } };
        }
        const table = op.table!;
        const shape: Shape = {
          inputs: table.inputs.map((input) => ({ type: input.type })),
          outputs: table.outputs.map((output) => ({ type: output.type })),
        };
        table.inputs.forEach((input) => (this.know(input.expr), this.know(input.label)));
        table.outputs.forEach((output) => this.know(output.name));
        const outputs = table.outputs.map((output) => this.same(output, { ...output, values: this.values(output.values, output.type) }));
        const rules = table.rules.map((rule) =>
          this.same(rule, { ...rule, when: this.cells(rule.when, shape.inputs, 'input'), then: this.cells(rule.then, shape.outputs, 'output') }),
        );
        // Without a key the id comes from the name; a later clash makes code pick another id, so this is a best guess.
        const id = op.key ?? ncNameFromText(op.name, 'decision');
        if (!this.shapes.has(id)) this.learnTable(id, shape);
        const same = rules.every((rule, index) => rule === table.rules[index]) && outputs.every((output, index) => output === table.outputs[index]);
        return same ? op : { ...op, table: { ...table, outputs, rules } };
      }
      case 'addInput': {
        this.know(op.expr);
        this.know(op.label);
        const shape = this.shapes.get(op.decisionId);
        shape?.inputs.splice(Math.min(op.at ?? shape.inputs.length, shape.inputs.length), 0, { type: op.type });
        return op;
      }
      case 'updateInput': {
        this.know(op.expr);
        this.know(op.label);
        for (const shape of this.shapes.values()) {
          const column = shape.inputs.find((candidate) => candidate.id === op.id);
          if (column && op.type !== undefined) column.type = op.type === '' ? undefined : op.type;
        }
        return op;
      }
      case 'removeInput': {
        for (const shape of this.shapes.values()) shape.inputs = shape.inputs.filter((column) => column.id !== op.id);
        return op;
      }
      case 'addOutput': {
        this.know(op.name);
        const shape = this.shapes.get(op.decisionId);
        shape?.outputs.splice(Math.min(op.at ?? shape.outputs.length, shape.outputs.length), 0, { type: op.type });
        return this.same(op, { ...op, values: this.values(op.values, op.type) });
      }
      case 'updateOutput': {
        this.know(op.name);
        let type = op.type === '' ? undefined : op.type;
        for (const shape of this.shapes.values()) {
          const column = shape.outputs.find((candidate) => candidate.id === op.id);
          if (!column) continue;
          if (op.type !== undefined) column.type = type;
          else type = column.type;
        }
        return this.same(op, { ...op, values: this.values(op.values, type) });
      }
      case 'removeOutput': {
        for (const shape of this.shapes.values()) shape.outputs = shape.outputs.filter((column) => column.id !== op.id);
        return op;
      }
      case 'addRule': {
        const shape = this.shapes.get(op.decisionId);
        if (!shape) return op;
        return this.same(op, { ...op, when: this.cells(op.when, shape.inputs, 'input'), then: this.cells(op.then, shape.outputs, 'output') });
      }
      case 'updateRule': {
        const shape = this.shapes.get(this.rules.get(op.id) ?? '');
        if (!shape) return op;
        const cells = op.cells?.map((cell) => {
          const input = shape.inputs.find((column) => column.id === cell.column);
          const output = shape.outputs.find((column) => column.id === cell.column);
          if (!input && !output) return cell;
          return this.same(cell, { ...cell, text: this.cell(cell.text, input ? 'input' : 'output', (input ?? output)?.type) });
        });
        return this.same(op, {
          ...op,
          ...(op.when ? { when: this.cells(op.when, shape.inputs, 'input') } : {}),
          ...(op.then ? { then: this.cells(op.then, shape.outputs, 'output') } : {}),
          ...(cells ? { cells: cells.every((cell, index) => cell === op.cells![index]) ? op.cells : cells } : {}),
        });
      }
      case 'setLiteral': {
        const text = this.expression(op.text);
        return text === op.text ? op : { ...op, text };
      }
      case 'renameDecision':
        this.know(op.name);
        return op;
      case 'addInputData':
        this.know(op.name);
        return op;
      case 'removeDecision':
        this.shapes.delete(op.id);
        return op;
      default:
        return op;
    }
  }
}

/**
 * Repairs the cells of `ops` against the tree they will be applied to. The returned ops are new objects
 * only where something changed; the tree is not touched.
 */
export function normalizeDmnOps(ops: DmnOp[], definitions: DmnElement): NormalizeResult {
  const normalizer = new Normalizer(definitions);
  const normalized = normalizer.run(ops);
  return { ops: normalized, diagnostics: normalizer.diagnostics };
}
