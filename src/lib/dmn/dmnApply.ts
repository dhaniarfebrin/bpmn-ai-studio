import { type IdSource, type IdTargetKind, collectIds, deriveNamedId, newElementId } from './dmnIds';
import type { DmnElement } from './dmnModdle';
import { type DmnOp, type LiteralSpec, type TableSpec, isMutatingOp } from './dmnOps';
import { type DrdLayoutResult, layoutDrd, removeDrdFor } from './drdLayout';
import { isNCName } from '../extFormat';

/**
 * Runs ops on a parsed DMN tree. The tree is changed in place: every element an op does not touch stays
 * the same moddle object, so its XML does not change. All or nothing: when an op fails, the earlier ops
 * of the batch are rolled back and the tree is as it was. New DRD shapes and edges are added by
 * `drdLayout.ts` once every op has worked.
 */

export type ApplyErrorCode =
  | 'notFound'
  | 'idInvalid'
  | 'idTaken'
  | 'wrongLogic'
  | 'arity'
  | 'cycle'
  | 'lastOutput'
  | 'invalid'
  | 'notApplicable';

export interface DmnApplyError {
  code: ApplyErrorCode;
  /** Index of the failing op in the batch. */
  opIndex: number;
  /** The ids the error is about (dangling or clashing). */
  ids: string[];
  text: string;
}

export interface CreatedId {
  kind: IdTargetKind | 'requirement';
  id: string;
  opIndex: number;
}

export interface ChangedIds {
  decisions: string[];
  inputData: string[];
  rules: string[];
  inputs: string[];
  outputs: string[];
}

export type ApplyResult =
  | { ok: true; created: CreatedId[]; changed: ChangedIds; removed: string[]; layout: DrdLayoutResult }
  | { ok: false; error: DmnApplyError };

class Fail extends Error {
  readonly code: ApplyErrorCode;
  readonly ids: string[];

  constructor(code: ApplyErrorCode, ids: string[], text: string) {
    super(text);
    this.code = code;
    this.ids = ids;
  }
}

// Every change goes through here so a failed batch can be undone in reverse order.
class Journal {
  private readonly undo: (() => void)[] = [];

  set(element: DmnElement, key: string, value: unknown) {
    const had = Object.prototype.hasOwnProperty.call(element, key);
    const old = element[key];
    element[key] = value;
    this.undo.push(() => {
      if (had) element[key] = old;
      else delete element[key];
    });
  }

  insert(items: DmnElement[], at: number, item: DmnElement) {
    items.splice(at, 0, item);
    this.undo.push(() => {
      items.splice(items.indexOf(item), 1);
    });
  }

  remove(items: DmnElement[], at: number): DmnElement {
    const [item] = items.splice(at, 1);
    this.undo.push(() => {
      items.splice(at, 0, item);
    });
    return item;
  }

  rollback() {
    for (const undo of this.undo.reverse()) undo();
    this.undo.length = 0;
  }
}

interface Ctx {
  definitions: DmnElement;
  journal: Journal;
  used: Set<string>;
  source?: IdSource;
  created: CreatedId[];
  removed: Set<string>;
  changed: Record<keyof ChangedIds, Set<string>>;
  opIndex: number;
}

const newId = (ctx: Ctx, prefix: string) => newElementId(ctx.used, prefix, ctx.source);
const refHref = (reference: unknown) => (reference as DmnElement | undefined)?.href as string | undefined;
const touch = (ctx: Ctx, kind: keyof ChangedIds, id: string) => ctx.changed[kind].add(id);
const clamp = (at: number | undefined, length: number) => (at === undefined ? length : Math.min(at, length));

// A many-valued property that moddle has not created yet reads as undefined; an empty array is not written to XML.
function items(element: DmnElement, key: string): DmnElement[] {
  if (!Array.isArray(element[key])) element[key] = [];
  return element[key] as DmnElement[];
}

function create(ctx: Ctx, type: string, attrs: Record<string, unknown>, parent?: DmnElement): DmnElement {
  const element = ctx.definitions.$model.create(type, attrs) as DmnElement;
  if (parent) element.$parent = parent;
  return element;
}

function created(ctx: Ctx, kind: CreatedId['kind'], id: string) {
  ctx.created.push({ kind, id, opIndex: ctx.opIndex });
}

const drgElements = (ctx: Ctx) => items(ctx.definitions, 'drgElement');
const decisionsOf = (ctx: Ctx) => drgElements(ctx).filter((element) => element.$type === 'dmn:Decision');

function findDecision(ctx: Ctx, id: string): DmnElement {
  const decision = decisionsOf(ctx).find((element) => element.id === id);
  if (!decision) throw new Fail('notFound', [id], `no decision with id "${id}"`);
  return decision;
}

function tableOf(decision: DmnElement): DmnElement {
  const logic = decision.decisionLogic as DmnElement | undefined;
  if (logic?.$type !== 'dmn:DecisionTable') {
    throw new Fail('wrongLogic', [decision.id as string], `decision "${decision.id}" is not a decision table`);
  }
  return logic;
}

function findRule(ctx: Ctx, id: string) {
  for (const decision of decisionsOf(ctx)) {
    const logic = decision.decisionLogic as DmnElement | undefined;
    if (logic?.$type !== 'dmn:DecisionTable') continue;
    const index = items(logic, 'rule').findIndex((rule) => rule.id === id);
    if (index >= 0) return { decision, table: logic, rule: items(logic, 'rule')[index], index };
  }
  throw new Fail('notFound', [id], `no rule with id "${id}"`);
}

function findColumn(ctx: Ctx, id: string, key: 'input' | 'output') {
  for (const decision of decisionsOf(ctx)) {
    const logic = decision.decisionLogic as DmnElement | undefined;
    if (logic?.$type !== 'dmn:DecisionTable') continue;
    const index = items(logic, key).findIndex((column) => column.id === id);
    if (index >= 0) return { decision, table: logic, column: items(logic, key)[index], index };
  }
  throw new Fail('notFound', [id], `no ${key} column with id "${id}"`);
}

// A key is the id the model wants and refers to in later ops of the batch, so it must be used as given.
function chooseId(ctx: Ctx, key: string | undefined, name: string, kind: 'decision' | 'inputData'): string {
  if (key === undefined) {
    const id = deriveNamedId(ctx.used, name, kind);
    ctx.used.add(id);
    return id;
  }
  if (!isNCName(key)) throw new Fail('idInvalid', [key], `"${key}" is not a valid id (letters, digits, "_", "-", "."; no spaces)`);
  if (ctx.used.has(key)) throw new Fail('idTaken', [key], `id "${key}" is already used`);
  ctx.used.add(key);
  return key;
}

const text = (value: string | undefined) => (value === undefined || value === '' ? undefined : value);

function newInput(ctx: Ctx, table: DmnElement, spec: { label?: string; expr: string; type?: string }, at?: number) {
  const input = create(ctx, 'dmn:InputClause', { id: newId(ctx, 'Input'), label: text(spec.label) }, table);
  input.inputExpression = create(
    ctx,
    'dmn:LiteralExpression',
    { id: newId(ctx, 'InputExpression'), typeRef: text(spec.type), text: spec.expr },
    input,
  );
  const inputs = items(table, 'input');
  const position = clamp(at, inputs.length);
  ctx.journal.insert(inputs, position, input);
  for (const rule of items(table, 'rule')) {
    const entries = items(rule, 'inputEntry');
    ctx.journal.insert(entries, clamp(position, entries.length), create(ctx, 'dmn:UnaryTests', { id: newId(ctx, 'UnaryTests'), text: '' }, rule));
  }
  created(ctx, 'input', input.id as string);
  touch(ctx, 'inputs', input.id as string);
  return input;
}

// The values are one UnaryTests text, `"high","mid","low"`, the way dmn-js writes the "Predefined values" of an output.
function setOutputValues(ctx: Ctx, output: DmnElement, values: string[]) {
  const list = values.map((value) => value.trim()).filter((value) => value !== '');
  const old = output.outputValues as DmnElement | undefined;
  if (old) removeIds(ctx, collectIds(old));
  const next =
    list.length === 0
      ? undefined
      : create(ctx, 'dmn:UnaryTests', { id: newId(ctx, 'UnaryTests'), text: list.join(',') }, output);
  ctx.journal.set(output, 'outputValues', next);
}

function newOutput(
  ctx: Ctx,
  table: DmnElement,
  spec: { label?: string; name?: string; type?: string; values?: string[] },
  at?: number,
) {
  const output = create(
    ctx,
    'dmn:OutputClause',
    { id: newId(ctx, 'Output'), label: text(spec.label), name: text(spec.name), typeRef: text(spec.type) },
    table,
  );
  if (spec.values) setOutputValues(ctx, output, spec.values);
  const outputs = items(table, 'output');
  const position = clamp(at, outputs.length);
  ctx.journal.insert(outputs, position, output);
  for (const rule of items(table, 'rule')) {
    const entries = items(rule, 'outputEntry');
    ctx.journal.insert(entries, clamp(position, entries.length), create(ctx, 'dmn:LiteralExpression', { id: newId(ctx, 'LiteralExpression'), text: '' }, rule));
  }
  created(ctx, 'output', output.id as string);
  touch(ctx, 'outputs', output.id as string);
  return output;
}

function newRule(ctx: Ctx, decision: DmnElement, table: DmnElement, spec: { when: string[]; then: string[]; note?: string }, at?: number) {
  const inputs = items(table, 'input').length;
  const outputs = items(table, 'output').length;
  if (spec.when.length !== inputs || spec.then.length !== outputs) {
    throw new Fail(
      'arity',
      [decision.id as string],
      `a rule of "${decision.id}" needs ${inputs} "when" and ${outputs} "then" cells, got ${spec.when.length} and ${spec.then.length}`,
    );
  }
  const rule = create(ctx, 'dmn:DecisionRule', { id: newId(ctx, 'Rule'), description: text(spec.note) });
  rule.$parent = table;
  rule.inputEntry = spec.when.map((cell) => create(ctx, 'dmn:UnaryTests', { id: newId(ctx, 'UnaryTests'), text: cell }, rule));
  rule.outputEntry = spec.then.map((cell) => create(ctx, 'dmn:LiteralExpression', { id: newId(ctx, 'LiteralExpression'), text: cell }, rule));
  const rules = items(table, 'rule');
  ctx.journal.insert(rules, clamp(at, rules.length), rule);
  created(ctx, 'rule', rule.id as string);
  touch(ctx, 'rules', rule.id as string);
  touch(ctx, 'decisions', decision.id as string);
  return rule;
}

function checkAggregation(hitPolicy: string | undefined, aggregation: string | undefined, decisionId: string) {
  if (aggregation !== undefined && hitPolicy !== 'COLLECT') {
    throw new Fail('invalid', [decisionId], `aggregation ${aggregation} is only valid with hit policy COLLECT`);
  }
}

function newTable(ctx: Ctx, decision: DmnElement, spec: TableSpec): DmnElement {
  checkAggregation(spec.hitPolicy, spec.aggregation, decision.id as string);
  const table = create(ctx, 'dmn:DecisionTable', { id: newId(ctx, 'DecisionTable'), input: [], output: [], rule: [] }, decision);
  if (spec.hitPolicy) table.hitPolicy = spec.hitPolicy;
  if (spec.aggregation) table.aggregation = spec.aggregation;
  for (const input of spec.inputs) newInput(ctx, table, input);
  for (const output of spec.outputs) newOutput(ctx, table, output);
  for (const rule of spec.rules) newRule(ctx, decision, table, rule);
  return table;
}

function setVariable(ctx: Ctx, decision: DmnElement, name: string | undefined, type: string | undefined) {
  const existing = decision.variable as DmnElement | undefined;
  if (existing) {
    if (name !== undefined) ctx.journal.set(existing, 'name', name);
    if (type !== undefined) ctx.journal.set(existing, 'typeRef', text(type));
    return;
  }
  ctx.journal.set(
    decision,
    'variable',
    create(ctx, 'dmn:InformationItem', { id: newId(ctx, 'InformationItem'), name: name ?? (decision.name as string), typeRef: text(type) }, decision),
  );
}

function newLiteral(ctx: Ctx, decision: DmnElement, spec: LiteralSpec): DmnElement {
  const literal = create(ctx, 'dmn:LiteralExpression', { id: newId(ctx, 'LiteralExpression'), text: spec.text, typeRef: text(spec.type) }, decision);
  setVariable(ctx, decision, text(spec.variable), spec.type);
  return literal;
}

function requiredKind(ctx: Ctx, requiredId: string): 'decision' | 'inputData' | 'knowledge' {
  const element = drgElements(ctx).find((candidate) => candidate.id === requiredId);
  if (!element) throw new Fail('notFound', [requiredId], `no decision, input data or knowledge model with id "${requiredId}"`);
  if (element.$type === 'dmn:Decision') return 'decision';
  if (element.$type === 'dmn:InputData') return 'inputData';
  if (element.$type === 'dmn:BusinessKnowledgeModel') return 'knowledge';
  throw new Fail('invalid', [requiredId], `"${requiredId}" (${element.$type}) cannot be required by a decision`);
}

const requirementRef = (requirement: DmnElement) =>
  refHref(requirement.requiredDecision ?? requirement.requiredInput ?? requirement.requiredKnowledge)?.replace(/^#/, '');

// Does `from` already depend on `target` through requiredDecision links?
function dependsOn(ctx: Ctx, from: string, target: string, seen = new Set<string>()): boolean {
  if (from === target) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  const decision = decisionsOf(ctx).find((candidate) => candidate.id === from);
  if (!decision) return false;
  return items(decision, 'informationRequirement').some((requirement) => {
    const next = refHref(requirement.requiredDecision)?.replace(/^#/, '');
    return next !== undefined && dependsOn(ctx, next, target, seen);
  });
}

function addRequirement(ctx: Ctx, decision: DmnElement, requiredId: string) {
  const kind = requiredKind(ctx, requiredId);
  if (kind === 'decision' && dependsOn(ctx, requiredId, decision.id as string)) {
    throw new Fail('cycle', [decision.id as string, requiredId], `"${decision.id}" requiring "${requiredId}" would make a cycle`);
  }
  const lists = { decision: 'informationRequirement', inputData: 'informationRequirement', knowledge: 'knowledgeRequirement' } as const;
  const existing = items(decision, lists[kind]);
  if (existing.some((requirement) => requirementRef(requirement) === requiredId)) return;
  const reference = create(ctx, 'dmn:DMNElementReference', { href: `#${requiredId}` });
  const [type, key] =
    kind === 'knowledge'
      ? (['dmn:KnowledgeRequirement', 'requiredKnowledge'] as const)
      : kind === 'decision'
        ? (['dmn:InformationRequirement', 'requiredDecision'] as const)
        : (['dmn:InformationRequirement', 'requiredInput'] as const);
  const requirement = create(ctx, type, { id: newId(ctx, type === 'dmn:KnowledgeRequirement' ? 'KnowledgeRequirement' : 'InformationRequirement'), [key]: reference }, decision);
  reference.$parent = requirement;
  ctx.journal.insert(existing, existing.length, requirement);
  created(ctx, 'requirement', requirement.id as string);
  touch(ctx, 'decisions', decision.id as string);
}

function removeRequirementsTo(ctx: Ctx, decision: DmnElement, requiredId: string): string[] {
  const gone: string[] = [];
  for (const key of ['informationRequirement', 'knowledgeRequirement', 'authorityRequirement']) {
    const list = items(decision, key);
    for (let index = list.length - 1; index >= 0; index--) {
      const reference = list[index].requiredDecision ?? list[index].requiredInput ?? list[index].requiredKnowledge ?? list[index].requiredAuthority;
      if (refHref(reference)?.replace(/^#/, '') !== requiredId) continue;
      gone.push(ctx.journal.remove(list, index).id as string);
    }
  }
  return gone;
}

function removeIds(ctx: Ctx, ids: Iterable<string>) {
  for (const id of ids) ctx.removed.add(id);
}

function removeNode(ctx: Ctx, node: DmnElement) {
  const nodeId = node.id as string;
  for (const decision of decisionsOf(ctx)) {
    if (decision === node) continue;
    const gone = removeRequirementsTo(ctx, decision, nodeId);
    if (gone.length > 0) {
      removeIds(ctx, gone);
      touch(ctx, 'decisions', decision.id as string);
    }
  }
  const all = drgElements(ctx);
  ctx.journal.remove(all, all.indexOf(node));
  removeIds(ctx, collectIds(node));
}

function applyOp(ctx: Ctx, op: DmnOp) {
  switch (op.op) {
    case 'addDecision': {
      const id = chooseId(ctx, op.key, op.name, 'decision');
      const decision = create(ctx, 'dmn:Decision', { id, name: op.name }, ctx.definitions);
      decision.decisionLogic = op.table ? newTable(ctx, decision, op.table) : newLiteral(ctx, decision, op.literal!);
      const all = drgElements(ctx);
      ctx.journal.insert(all, all.length, decision);
      created(ctx, 'decision', id);
      touch(ctx, 'decisions', id);
      for (const requiredId of [...(op.requires?.decisions ?? []), ...(op.requires?.inputs ?? [])]) addRequirement(ctx, decision, requiredId);
      return;
    }
    case 'renameDecision': {
      const decision = findDecision(ctx, op.id);
      const variable = decision.variable as DmnElement | undefined;
      if (variable && variable.name === decision.name) ctx.journal.set(variable, 'name', op.name);
      ctx.journal.set(decision, 'name', op.name);
      touch(ctx, 'decisions', op.id);
      return;
    }
    case 'removeDecision': {
      removeNode(ctx, findDecision(ctx, op.id));
      return;
    }
    case 'setHitPolicy': {
      const decision = findDecision(ctx, op.decisionId);
      const table = tableOf(decision);
      checkAggregation(op.hitPolicy, op.aggregation, op.decisionId);
      ctx.journal.set(table, 'hitPolicy', op.hitPolicy);
      ctx.journal.set(table, 'aggregation', op.aggregation);
      touch(ctx, 'decisions', op.decisionId);
      return;
    }
    case 'addInput': {
      const decision = findDecision(ctx, op.decisionId);
      newInput(ctx, tableOf(decision), op, op.at);
      touch(ctx, 'decisions', op.decisionId);
      return;
    }
    case 'updateInput': {
      const { decision, column } = findColumn(ctx, op.id, 'input');
      const expression = column.inputExpression as DmnElement;
      if (op.label !== undefined) ctx.journal.set(column, 'label', text(op.label));
      if (op.expr !== undefined) ctx.journal.set(expression, 'text', op.expr);
      if (op.type !== undefined) ctx.journal.set(expression, 'typeRef', text(op.type));
      touch(ctx, 'inputs', op.id);
      touch(ctx, 'decisions', decision.id as string);
      return;
    }
    case 'removeInput': {
      const { decision, table, index } = findColumn(ctx, op.id, 'input');
      removeIds(ctx, collectIds(ctx.journal.remove(items(table, 'input'), index)));
      for (const rule of items(table, 'rule')) {
        const entries = items(rule, 'inputEntry');
        if (index < entries.length) removeIds(ctx, collectIds(ctx.journal.remove(entries, index)));
      }
      touch(ctx, 'decisions', decision.id as string);
      return;
    }
    case 'addOutput': {
      const decision = findDecision(ctx, op.decisionId);
      newOutput(ctx, tableOf(decision), op, op.at);
      touch(ctx, 'decisions', op.decisionId);
      return;
    }
    case 'updateOutput': {
      const { decision, column } = findColumn(ctx, op.id, 'output');
      if (op.label !== undefined) ctx.journal.set(column, 'label', text(op.label));
      if (op.name !== undefined) ctx.journal.set(column, 'name', text(op.name));
      if (op.type !== undefined) ctx.journal.set(column, 'typeRef', text(op.type));
      if (op.values !== undefined) setOutputValues(ctx, column, op.values);
      touch(ctx, 'outputs', op.id);
      touch(ctx, 'decisions', decision.id as string);
      return;
    }
    case 'removeOutput': {
      const { decision, table, index } = findColumn(ctx, op.id, 'output');
      if (items(table, 'output').length === 1) {
        throw new Fail('lastOutput', [op.id], `"${op.id}" is the only output of "${decision.id}"; a table needs one`);
      }
      removeIds(ctx, collectIds(ctx.journal.remove(items(table, 'output'), index)));
      for (const rule of items(table, 'rule')) {
        const entries = items(rule, 'outputEntry');
        if (index < entries.length) removeIds(ctx, collectIds(ctx.journal.remove(entries, index)));
      }
      touch(ctx, 'decisions', decision.id as string);
      return;
    }
    case 'addRule': {
      const decision = findDecision(ctx, op.decisionId);
      newRule(ctx, decision, tableOf(decision), op, op.at);
      return;
    }
    case 'updateRule': {
      const { decision, table, rule } = findRule(ctx, op.id);
      const inputs = items(table, 'input');
      const outputs = items(table, 'output');
      const setCell = (key: 'inputEntry' | 'outputEntry', index: number, value: string) => {
        const entries = items(rule, key);
        while (entries.length <= index) {
          ctx.journal.insert(
            entries,
            entries.length,
            create(ctx, key === 'inputEntry' ? 'dmn:UnaryTests' : 'dmn:LiteralExpression', { id: newId(ctx, key === 'inputEntry' ? 'UnaryTests' : 'LiteralExpression'), text: '' }, rule),
          );
        }
        ctx.journal.set(entries[index], 'text', value);
      };
      const arity = (key: 'when' | 'then', count: number) => {
        const given = op[key];
        if (given !== undefined && given.length !== count) {
          throw new Fail('arity', [op.id], `"${key}" of rule "${op.id}" needs ${count} cells, got ${given.length}`);
        }
      };
      arity('when', inputs.length);
      arity('then', outputs.length);
      op.when?.forEach((value, index) => setCell('inputEntry', index, value));
      op.then?.forEach((value, index) => setCell('outputEntry', index, value));
      for (const cell of op.cells ?? []) {
        const inputIndex = inputs.findIndex((column) => column.id === cell.column);
        const outputIndex = outputs.findIndex((column) => column.id === cell.column);
        if (inputIndex < 0 && outputIndex < 0) {
          throw new Fail('notFound', [cell.column], `no column with id "${cell.column}" in the table of rule "${op.id}"`);
        }
        if (inputIndex >= 0) setCell('inputEntry', inputIndex, cell.text);
        else setCell('outputEntry', outputIndex, cell.text);
      }
      if (op.note !== undefined) ctx.journal.set(rule, 'description', text(op.note));
      touch(ctx, 'rules', op.id);
      touch(ctx, 'decisions', decision.id as string);
      return;
    }
    case 'removeRule': {
      const { decision, table, index } = findRule(ctx, op.id);
      removeIds(ctx, collectIds(ctx.journal.remove(items(table, 'rule'), index)));
      touch(ctx, 'decisions', decision.id as string);
      return;
    }
    case 'moveRule': {
      const { decision, table, index } = findRule(ctx, op.id);
      const rules = items(table, 'rule');
      const rule = ctx.journal.remove(rules, index);
      ctx.journal.insert(rules, Math.min(op.to, rules.length), rule);
      touch(ctx, 'rules', op.id);
      touch(ctx, 'decisions', decision.id as string);
      return;
    }
    case 'setLiteral': {
      const decision = findDecision(ctx, op.decisionId);
      const logic = decision.decisionLogic as DmnElement | undefined;
      if (logic && logic.$type !== 'dmn:LiteralExpression') {
        throw new Fail('wrongLogic', [op.decisionId], `decision "${op.decisionId}" is not a literal expression`);
      }
      if (!logic) {
        ctx.journal.set(decision, 'decisionLogic', newLiteral(ctx, decision, op));
      } else {
        ctx.journal.set(logic, 'text', op.text);
        if (op.type !== undefined) ctx.journal.set(logic, 'typeRef', text(op.type));
        setVariable(ctx, decision, text(op.variable), op.type);
      }
      touch(ctx, 'decisions', op.decisionId);
      return;
    }
    case 'addInputData': {
      const id = chooseId(ctx, op.key, op.name, 'inputData');
      const inputData = create(ctx, 'dmn:InputData', { id, name: op.name }, ctx.definitions);
      if (text(op.type)) {
        inputData.variable = create(ctx, 'dmn:InformationItem', { id: newId(ctx, 'InformationItem'), name: op.name, typeRef: op.type }, inputData);
      }
      const all = drgElements(ctx);
      ctx.journal.insert(all, all.length, inputData);
      created(ctx, 'inputData', id);
      touch(ctx, 'inputData', id);
      return;
    }
    case 'removeInputData': {
      const node = drgElements(ctx).find((element) => element.id === op.id && element.$type === 'dmn:InputData');
      if (!node) throw new Fail('notFound', [op.id], `no input data with id "${op.id}"`);
      removeNode(ctx, node);
      return;
    }
    case 'addRequirement': {
      addRequirement(ctx, findDecision(ctx, op.decisionId), op.requiredId);
      return;
    }
    case 'removeRequirement': {
      const decision = findDecision(ctx, op.decisionId);
      const gone = removeRequirementsTo(ctx, decision, op.requiredId);
      if (gone.length === 0) {
        throw new Fail('notFound', [op.decisionId, op.requiredId], `"${op.decisionId}" does not require "${op.requiredId}"`);
      }
      removeIds(ctx, gone);
      touch(ctx, 'decisions', op.decisionId);
      return;
    }
    case 'clarify':
    case 'unsupported':
      return;
    default: {
      const unknown: never = op;
      throw new Fail('invalid', [], `unknown op ${JSON.stringify(unknown)}`);
    }
  }
}

const sorted = (set: Set<string>) => [...set];

/**
 * Applies `ops` in order. On success the same `definitions` object is changed, DRD shapes and edges for new
 * nodes and requirements are added, and the result lists what was created, changed and removed. On failure
 * nothing is changed. A batch with `clarify` or `unsupported` is refused: those are answers for the user.
 */
export function applyDmnOps(definitions: DmnElement, ops: DmnOp[], source?: IdSource): ApplyResult {
  const blocked = ops.findIndex((op) => !isMutatingOp(op));
  if (blocked >= 0) {
    return { ok: false, error: { code: 'notApplicable', opIndex: blocked, ids: [], text: `op "${ops[blocked].op}" is a reply, not a change` } };
  }
  const ctx: Ctx = {
    definitions,
    journal: new Journal(),
    used: collectIds(definitions),
    source,
    created: [],
    removed: new Set(),
    changed: { decisions: new Set(), inputData: new Set(), rules: new Set(), inputs: new Set(), outputs: new Set() },
    opIndex: 0,
  };
  try {
    ops.forEach((op, index) => {
      ctx.opIndex = index;
      applyOp(ctx, op);
    });
  } catch (error) {
    ctx.journal.rollback();
    if (error instanceof Fail) {
      return { ok: false, error: { code: error.code, opIndex: ctx.opIndex, ids: error.ids, text: error.message } };
    }
    throw error;
  }
  removeDrdFor(definitions, ctx.removed);
  const layout = layoutDrd(definitions, source);
  // An id created and removed within the batch is neither.
  const created = ctx.created.filter((entry) => !ctx.removed.has(entry.id));
  const stillThere = (set: Set<string>) => sorted(new Set([...set].filter((id) => !ctx.removed.has(id))));
  return {
    ok: true,
    created,
    changed: {
      decisions: stillThere(ctx.changed.decisions),
      inputData: stillThere(ctx.changed.inputData),
      rules: stillThere(ctx.changed.rules),
      inputs: stillThere(ctx.changed.inputs),
      outputs: stillThere(ctx.changed.outputs),
    },
    removed: sorted(ctx.removed),
    layout,
  };
}
