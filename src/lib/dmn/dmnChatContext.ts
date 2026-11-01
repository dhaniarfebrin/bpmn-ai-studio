import type { ExecutionTarget } from '../bpmnModdle';
import { oneLine } from '../forms/formContext';
import type { DmnElement } from './dmnModdle';
import { projectDmn, type ProjectedDecision, type ProjectedRule, type ProjectedTable } from './dmnProject';
import { describeDmnRef, selectedDecisionIds, type ResolvedDmnSelection } from './dmnSelection';
import { validateDmn } from './dmnValidate';

/**
 * The [DECISIONS] block of an answer call: the decision tables of the process and, for the decisions the user
 * means, their rules. The same idea as [FORMS] (`forms/formChatContext.ts`): built by code from the stored
 * decisions, never by the model. Names and cells are the user's or the AI's text, so each one goes through `oneLine`;
 * ids never appear, and the words for kinds and hit policies are fixed English.
 */

export interface DecisionsBlockInput {
  definitions: DmnElement;
  target: ExecutionTarget;
  /** What the user selected in the Decisions workspace. */
  selection?: ResolvedDmnSelection;
  prompt: string;
  /** Names of the Business Rule Tasks that call a decision. */
  usedBy?: (decisionId: string) => readonly string[];
}

const MAX_SUMMARY_DECISIONS = 40;
const MAX_DETAIL_DECISIONS = 3;
const MAX_RULES = 25;
const MAX_PROBLEMS = 5;
const NAME_CHARS = 80;
const CELL_CHARS = 40;
const PROBLEM_CHARS = 160;

const HIT_POLICY: Record<string, string> = {
  UNIQUE: 'unique (one rule can match)',
  FIRST: 'first (the first matching rule wins)',
  PRIORITY: 'priority',
  ANY: 'any (matching rules agree)',
  COLLECT: 'collect (all matching rules)',
  'RULE ORDER': 'rule order (all matching rules, in table order)',
  'OUTPUT ORDER': 'output order',
};

const quote = (text: string | undefined, max = NAME_CHARS) => `"${oneLine(text, max)}"`;
const plural = (n: number, one: string, other: string) => (n === 1 ? `1 ${one}` : `${n} ${other}`);
// Words and digits only, so punctuation around a name in a prompt does not hide it.
const words = (text: string) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

const inputName = (input: ProjectedTable['inputs'][number]) => oneLine(input.label || input.expr, NAME_CHARS);
const outputName = (output: ProjectedTable['outputs'][number]) => oneLine(output.label || output.name, NAME_CHARS);
const cell = (text: string) => (text.trim() === '' || text.trim() === '-' ? 'any' : quote(text, CELL_CHARS));

function hitPolicyWords(table: ProjectedTable): string {
  const base = HIT_POLICY[table.hitPolicy] ?? oneLine(table.hitPolicy.toLowerCase(), 30);
  return table.aggregation ? `${base}, aggregation ${oneLine(table.aggregation.toLowerCase(), 20)}` : base;
}

function summaryLine(decision: ProjectedDecision, users: readonly string[]): string {
  const name = quote(decision.name);
  const used = users.length > 0 ? ` Used by: ${users.slice(0, 5).map((user) => quote(user, 60)).join(', ')}.` : ' Used by no task.';
  if (decision.table) {
    const { table } = decision;
    const inputs = table.inputs.map((input) => quote(inputName(input))).join(', ') || 'none';
    const outputs = table.outputs.map((output) => quote(outputName(output))).join(', ') || 'none';
    return `- ${name}: decision table, hit policy ${hitPolicyWords(table)}, ${plural(table.rules.length, 'rule', 'rules')}. Inputs: ${inputs}. Outputs: ${outputs}.${used}`;
  }
  if (decision.literal) return `- ${name}: expression "${oneLine(decision.literal.text, 120)}".${used}`;
  return `- ${name}: other kind of decision logic.${used}`;
}

function ruleLine(n: number, rule: ProjectedRule, table: ProjectedTable, selected: boolean): string {
  const when = table.inputs.map((input, i) => `${quote(inputName(input))} ${cell(rule.when[i] ?? '')}`).join(' and ');
  const then = table.outputs.map((output, i) => `${quote(outputName(output))} = ${cell(rule.then[i] ?? '')}`).join(', ');
  const note = rule.note ? ` (note: ${oneLine(rule.note, 80)})` : '';
  return `${n}. when ${when || 'always'} -> ${then}${note}${selected ? ' (selected)' : ''}`;
}

function detailLines(decision: ProjectedDecision, selectedRules: Set<string>): string[] {
  const { table } = decision;
  if (!table) return [];
  const shown = table.rules.slice(0, MAX_RULES).map((rule, i) => ruleLine(i + 1, rule, table, selectedRules.has(rule.id)));
  const more = table.rules.length - shown.length;
  return [`Rules of ${quote(decision.name)}:`, ...shown, ...(more > 0 ? [`+${more} more rules`] : [])];
}

function selectionLine(definitions: DmnElement, selection: ResolvedDmnSelection): string {
  const parts = selection.refs.map((ref) => {
    const info = describeDmnRef(definitions, ref);
    if (ref.kind === 'decision') return `decision ${quote(info.name)}`;
    if (ref.kind === 'inputData') return `input data ${quote(info.name)}`;
    const owner = `of ${quote(info.decisionName)}`;
    if (ref.kind === 'rule') return `row ${info.row} ${owner}`;
    return `${ref.kind} column ${quote(info.name)} ${owner}`;
  });
  if (selection.overflow > 0) parts.push(`+${selection.overflow} more`);
  return `Selected in the Decisions workspace: ${parts.join('; ')}`;
}

/** Empty when the diagram has no decisions. */
export function decisionsBlock({ definitions, target, selection, prompt, usedBy }: DecisionsBlockInput): string {
  const projection = projectDmn(definitions, target);
  const decisions = projection.decisions.filter((decision) => decision.id);
  if (decisions.length === 0) return '';

  const lines = ['[DECISIONS]', `Decisions: ${decisions.length}.`];
  for (const decision of decisions.slice(0, MAX_SUMMARY_DECISIONS)) lines.push(summaryLine(decision, usedBy?.(decision.id) ?? []));
  if (decisions.length > MAX_SUMMARY_DECISIONS) lines.push(`+${decisions.length - MAX_SUMMARY_DECISIONS} more decisions`);

  const hasSelection = Boolean(selection && (selection.refs.length > 0 || selection.overflow > 0));
  if (selection && hasSelection) lines.push(selectionLine(definitions, selection));

  // The selected decisions come first, then the ones the prompt names; the rest are only in the summary.
  const asked = words(prompt);
  const detailIds = [...selectedDecisionIds(selection)];
  for (const decision of decisions) {
    const name = words(decision.name ?? '');
    if (name.trim() && asked.includes(name) && !detailIds.includes(decision.id)) detailIds.push(decision.id);
  }
  const selectedRules = new Set((selection?.refs ?? []).filter((ref) => ref.kind === 'rule').map((ref) => ref.id));
  const detailed = detailIds
    .map((id) => decisions.find((decision) => decision.id === id))
    .filter((decision): decision is ProjectedDecision => !!decision?.table)
    .slice(0, MAX_DETAIL_DECISIONS);
  for (const decision of detailed) lines.push(...detailLines(decision, selectedRules));
  if (decisions.some((decision) => decision.table) && detailed.length === 0) {
    lines.push('Rules are not listed: ask the user to select a decision or name it.');
  }

  const problems = validateDmn(definitions, target).map((issue) => oneLine(issue.text, PROBLEM_CHARS)).filter(Boolean);
  if (problems.length > 0) {
    const more = problems.length - MAX_PROBLEMS;
    lines.push(`Problems the user sees: ${problems.slice(0, MAX_PROBLEMS).join(' | ')}${more > 0 ? ` | +${more} more` : ''}`);
  }
  return lines.join('\n');
}
