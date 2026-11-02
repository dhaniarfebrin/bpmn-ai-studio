import { readLink } from '../../dmn/decisionLink';
import type { DmnProjection, ProjectedDecision } from '../../dmn/dmnProject';
import { PLACEHOLDER } from '../../enginePlaceholders';
import { graphTarget } from '../../graphTarget';
import type { RichGraph, RichGraphElement, RichGraphFlow } from '../../richGraphSchema';
import { assignIds, type IdRegistry } from '../ids';
import type { DocItem, DocLang } from '../model';
import { fill } from '../templates/text';
import { RULES_TEXT, type RulesTextKey } from './rules.text';

/**
 * Business rules of the requirements document, derived by code: decision points (gateways), repeating
 * steps (loops and multi-instance), the decision tables of the DMN projection and the link from each
 * Business Rule Task to its decision. Takes the DMN projection as it is (no moddle here). Pure.
 * Every fact the diagram does not hold (a branch condition, a loop condition, a table without rules)
 * becomes a `confirm` item; nothing is guessed. Engine `ext` is never read except through `readLink`,
 * which gives the decision id and the result variable only.
 */

export interface RulesInput {
  graph: RichGraph;
  /** The decision file as the DMN projection; `null` when the diagram has none. */
  dmn: DmnProjection | null;
  /** A decision file exists but could not be read. */
  dmnUnreadable?: boolean;
  registry: IdRegistry;
  lang: DocLang;
}

/** One decision table as rows, for a renderer that prints a real table. */
export interface RuleTable {
  decisionId: string;
  name: string;
  hitPolicy: string;
  aggregation?: string;
  inputs: string[];
  outputs: string[];
  /** `when` and `then` hold one value per input and output column, empty where the rule says nothing. */
  rows: { reqId: string; when: string[]; then: string[]; note?: string }[];
  /** Names of the Business Rule Tasks that call the decision. */
  usedBy: string[];
}

export interface RulesResult {
  /** Items of the `rules` section, in the order they are printed. */
  items: DocItem[];
  tables: RuleTable[];
  registry: IdRegistry;
}

const GATEWAY_KIND: Record<string, 'exclusive' | 'inclusive' | 'complex' | 'eventBased'> = {
  'bpmn:ExclusiveGateway': 'exclusive',
  'bpmn:InclusiveGateway': 'inclusive',
  'bpmn:ComplexGateway': 'complex',
  'bpmn:EventBasedGateway': 'eventBased',
};
const BRT = 'bpmn:BusinessRuleTask';
const PLACEHOLDER_CONDITIONS = new Set<string>([
  PLACEHOLDER.c7.condition,
  PLACEHOLDER.c8.condition,
]);

const clean = (text: string | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
const isSequence = (f: RichGraphFlow) => (f.kind ?? 'sequence') === 'sequence';
/** A condition the app filled in so an engine diagram can deploy is not a condition the process states. */
const realCondition = (condition: string | undefined) => {
  const c = clean(condition);
  return c !== '' && !PLACEHOLDER_CONDITIONS.has(c) ? c : undefined;
};

/** Element ids in flow order: breadth first from the start events, boundary events after their task, the rest in element order. */
function flowOrder(graph: RichGraph, out: Map<string, RichGraphFlow[]>): string[] {
  const ids = new Set(graph.elements.map((e) => e.id));
  const boundaries = new Map<string, string[]>();
  for (const e of graph.elements)
    if (e.type === 'bpmn:BoundaryEvent' && e.attachedTo && ids.has(e.attachedTo))
      (boundaries.get(e.attachedTo) ?? boundaries.set(e.attachedTo, []).get(e.attachedTo)!).push(
        e.id
      );
  const order: string[] = [];
  const seen = new Set<string>();
  const queue = graph.elements.filter((e) => e.type === 'bpmn:StartEvent').map((e) => e.id);
  while (queue.length) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    order.push(id);
    for (const f of out.get(id) ?? []) queue.push(f.to);
    queue.push(...(boundaries.get(id) ?? []));
  }
  for (const e of graph.elements) if (!seen.has(e.id)) order.push(e.id);
  return order;
}

interface Pending {
  /** Registry key of the requirement id, when the item is a requirement. */
  key?: string;
  text: string;
  refs: string[];
  confirm: boolean;
}

export function deriveRules({
  graph,
  dmn,
  dmnUnreadable,
  registry,
  lang,
}: RulesInput): RulesResult {
  const t = RULES_TEXT[lang];
  const say = (key: RulesTextKey, vars?: Record<string, string | number>) => fill(t[key], vars);

  const els = new Map<string, RichGraphElement>(graph.elements.map((e) => [e.id, e]));
  const out = new Map<string, RichGraphFlow[]>();
  for (const f of graph.flows) {
    if (!isSequence(f) || !els.has(f.from) || !els.has(f.to)) continue;
    (out.get(f.from) ?? out.set(f.from, []).get(f.from)!).push(f);
  }
  const ordered = flowOrder(graph, out).map((id) => els.get(id)!);
  const nameOf = (e: RichGraphElement | undefined) => clean(e?.name) || say('step.unnamed');
  const target = graphTarget(graph);

  // Every item in print order: decision points, repeats, per decision its header and rules, then the task links.
  const list: Pending[] = [];

  // Decision points
  for (const gateway of ordered) {
    const kind = GATEWAY_KIND[gateway.type];
    const flows = out.get(gateway.id) ?? [];
    if (!kind || flows.length < 2) continue;
    const missing: string[] = [];
    const branches = flows.map((f) => {
      const label = clean(f.label);
      const condition = realCondition(f.condition);
      const to = nameOf(els.get(f.to));
      const when =
        label && condition
          ? say('branch.labelCondition', { label, condition })
          : label || condition || '';
      if (kind !== 'eventBased' && !f.default && !condition) missing.push(label || to);
      if (f.default)
        return when
          ? say('branch.whenDefault', { when, target: to })
          : say('branch.otherwise', { target: to });
      return when
        ? say('branch.when', { when, target: to })
        : say('branch.noCondition', { target: to });
    });
    const text = [
      say(`gateway.${kind}`, { name: clean(gateway.name) || say('gateway.unnamed') }),
      `${branches.join('; ')}.`,
      missing.length ? say('gateway.noCondition', { paths: missing.join(', ') }) : '',
    ]
      .filter(Boolean)
      .join(' ');
    list.push({
      key: `gw:${gateway.id}`,
      text,
      refs: [gateway.id, ...flows.map((f) => f.id)],
      confirm: missing.length > 0,
    });
  }

  // Repeating steps
  for (const e of ordered) {
    if (!e.loop) continue;
    const name = nameOf(e);
    const condition = realCondition(e.loop.condition);
    const parts: string[] = [];
    let confirm = false;
    if (e.loop.type === 'standard') {
      if (condition) {
        parts.push(
          say(e.loop.testBefore ? 'loop.standard.before' : 'loop.standard.after', {
            name,
            condition,
          })
        );
        if (e.loop.maximum) parts.push(say('loop.standard.maximum', { maximum: e.loop.maximum }));
      } else {
        parts.push(say('loop.standard.noCondition', { name }));
        confirm = true;
      }
    } else {
      parts.push(say(e.loop.type === 'parallel' ? 'loop.parallel' : 'loop.sequential', { name }));
      const cardinality = clean(e.loop.cardinality);
      if (cardinality) parts.push(say('loop.cardinality', { cardinality }));
      else {
        parts.push(say('loop.noCardinality'));
        confirm = true;
      }
      const completion = realCondition(e.loop.completionCondition);
      if (completion) parts.push(say('loop.completion', { condition: completion }));
    }
    list.push({ key: `loop:${e.id}`, text: parts.join(' '), refs: [e.id], confirm });
  }

  // Decision tables
  const tasksOf = (decisionId: string) =>
    ordered.filter((e) => e.type === BRT && readLink(e, target)?.decisionId === decisionId);
  const tables: RuleTable[] = [];
  const rowKeys: { row: RuleTable['rows'][number]; key: string }[] = [];

  if (dmnUnreadable) list.push({ text: say('dmn.unreadable'), refs: [], confirm: true });
  for (const decision of dmn?.decisions ?? []) {
    const name = clean(decision.name) || decision.id;
    const usedBy = tasksOf(decision.id);
    const used = usedBy.length
      ? say('dmn.usedBy', { list: usedBy.map(nameOf).join(', ') })
      : say('dmn.unused');
    const needs = requirements(dmn!, decision);
    const needsText = needs.length ? say('dmn.requires', { list: needs.join(', ') }) : '';
    const refs = [decision.id, ...usedBy.map((e) => e.id)];

    if (decision.logic === 'literal' && decision.literal) {
      const { text, variable } = decision.literal;
      list.push({
        key: `dmn:${decision.id}`,
        text: [
          say('dmn.literal', { name, text: clean(text) }),
          variable ? say('dmn.literalResult', { variable }) : '',
          needsText,
          used,
        ]
          .filter(Boolean)
          .join(' '),
        refs,
        confirm: false,
      });
    } else if (decision.logic === 'table' && decision.table) {
      const table = decision.table;
      const inputs = table.inputs.map(
        (c, i) => clean(c.label) || clean(c.expr) || say('dmn.unnamedInput', { n: i + 1 })
      );
      const outputs = table.outputs.map(
        (c, i) => clean(c.label) || clean(c.name) || say('dmn.unnamedOutput', { n: i + 1 })
      );
      const policy = table.hitPolicy.trim().toUpperCase();
      const aggregation = table.aggregation?.trim().toUpperCase();
      const aggWord = aggregation
        ? ((t as Record<string, string>)[`agg.${aggregation}`] ?? aggregation)
        : '';
      list.push({
        text: [
          say('dmn.head', {
            name,
            policy: (t as Record<string, string>)[`hit.${policy}`] ?? table.hitPolicy,
          }),
          inputs.length ? say('dmn.inputs', { list: inputs.join(', ') }) : '',
          outputs.length ? say('dmn.outputs', { list: outputs.join(', ') }) : '',
          aggWord ? say('dmn.aggregation', { aggregation: aggWord }) : '',
          needsText,
          used,
          table.rules.length ? '' : say('dmn.noRules'),
        ]
          .filter(Boolean)
          .join(' '),
        refs,
        confirm: table.rules.length === 0,
      });
      const entry = (labels: string[], values: string[]) =>
        values
          .map((v, i) => [labels[i] ?? '', clean(v)] as const)
          .filter(([, v]) => v !== '' && v !== '-')
          .map(([label, v]) => (label ? `${label}: ${v}` : v));
      /** One cell per column, the value alone: a blank cell stays empty so the columns line up. */
      const cells = (labels: string[], values: string[]) =>
        Array.from({ length: Math.max(labels.length, values.length) }, (_, i) => {
          const v = clean(values[i]);
          return v === '-' ? '' : v;
        });
      const view: RuleTable = {
        decisionId: decision.id,
        name,
        hitPolicy: table.hitPolicy,
        ...(table.aggregation ? { aggregation: table.aggregation } : {}),
        inputs,
        outputs,
        rows: [],
        usedBy: usedBy.map(nameOf),
      };
      table.rules.forEach((rule, i) => {
        const when = entry(inputs, rule.when);
        const then = entry(outputs, rule.then);
        const note = clean(rule.note);
        const text = [
          when.length
            ? say('dmn.rule', {
                when: when.join('; '),
                then: then.join('; ') || say('dmn.noResult'),
              })
            : say('dmn.ruleAlways', { then: then.join('; ') || say('dmn.noResult') }),
          note ? say('dmn.note', { note: note.replace(/\.+$/, '') }) : '',
        ]
          .filter(Boolean)
          .join(' ');
        const key = `dmn:${decision.id}/${rule.id || `#${i + 1}`}`;
        list.push({
          key,
          text,
          refs: [decision.id, rule.id].filter(Boolean),
          confirm: then.length === 0,
        });
        const row = {
          reqId: '',
          when: cells(inputs, rule.when),
          then: cells(outputs, rule.then),
          ...(note ? { note } : {}),
        };
        view.rows.push(row);
        rowKeys.push({ row, key });
      });
      tables.push(view);
    } else {
      list.push({ text: say('dmn.other', { name }), refs, confirm: true });
    }
  }

  // Business Rule Tasks and their decisions
  const decisionById = new Map((dmn?.decisions ?? []).map((d) => [d.id, d]));
  for (const task of ordered.filter((e) => e.type === BRT)) {
    const link = readLink(task, target);
    const taskName = nameOf(task);
    if (!link) {
      list.push({ text: say('link.none', { task: taskName }), refs: [task.id], confirm: true });
      continue;
    }
    const decision = decisionById.get(link.decisionId);
    const decisionName = clean(decision?.name) || link.decisionId;
    if (decision) {
      list.push({
        text: [
          say('link.evaluates', { task: taskName, decision: decisionName }),
          link.resultVariable ? say('link.result', { variable: link.resultVariable }) : '',
        ]
          .filter(Boolean)
          .join(' '),
        refs: [task.id, decision.id],
        confirm: false,
      });
    } else {
      list.push({
        text: say(dmn ? 'link.notFound' : 'link.noFile', {
          task: taskName,
          decision: decisionName,
        }),
        refs: [task.id, link.decisionId],
        confirm: true,
      });
    }
  }

  // One id pass over every requirement, so numbers follow print order.
  const { registry: next, ids } = assignIds(
    registry,
    'BR',
    list.flatMap((p) => (p.key ? [p.key] : []))
  );
  for (const { row, key } of rowKeys) row.reqId = ids.get(key)!;

  const items: DocItem[] = list.map((p) => ({
    ...(p.key ? { reqId: ids.get(p.key) } : {}),
    text: p.text,
    refs: p.refs,
    status: p.confirm ? 'confirm' : 'ok',
    origin: 'derived',
  }));
  if (items.length === 0)
    items.push({ text: say('none'), refs: [], status: 'ok', origin: 'derived' });
  return { items, tables, registry: next };
}

/** Names of the decisions and input data a decision needs, in the order the projection lists them. */
function requirements(dmn: DmnProjection, decision: ProjectedDecision): string[] {
  const names = (ids: string[], pool: { id: string; name?: string }[]) =>
    ids.map((id) => clean(pool.find((x) => x.id === id)?.name) || id);
  return [
    ...names(decision.requires.decisions, dmn.decisions),
    ...names(decision.requires.inputs, dmn.inputData),
  ];
}
