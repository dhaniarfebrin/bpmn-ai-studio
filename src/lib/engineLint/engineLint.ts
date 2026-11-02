import { Linter } from 'bpmnlint';
import StaticResolver from 'bpmnlint/lib/resolver/static-resolver';
import type { ExecutionTarget } from '../bpmnModdle';
import { C7_SEVERITY, c7Findings } from './c7Rules';
import { configNameFor, parseVersion, PLAN_CONFIGS, type EngineVersion } from './engineConfig';
import { getEntryIds, is, type Node } from './entryIds';
import { cache } from './ruleCache';

/**
 * The engine check: a pure lint over a moddle `definitions` tree (the live canvas or a parsed
 * file) for a Camunda 7 or 8 target. Camunda 8 runs `bpmnlint-plugin-camunda-compat` (the config of
 * the declared engine version, see engineConfig); Camunda 7 adds our own rules (c7Rules) to the
 * plugin's one rule. It never reads or writes the app's graph and never blocks anything: callers show
 * the result. Import it lazily, it carries the rule bundle.
 */

export type EngineIssueSeverity = 'error' | 'warn' | 'info';

export interface EngineIssue {
  /** The diagram element to select: the one the properties panel shows (the participant for a process). */
  elementId: string;
  /** Panel entries the issue is about; empty when there is no field to jump to. */
  entryIds: string[];
  /** `data.type` of a camunda-compat report (`camunda.propertyRequired`) or one of ours (`c7.*`). */
  code: string;
  severity: EngineIssueSeverity;
  /** Rule that raised it, `camunda-compat/<rule>` or `c7/<name>`. */
  rule: string;
  /** English text of the report, the fallback for a code without a translation. */
  message: string;
  /** Text values of the report, for a message: `element` (name or id) and, when known, `elementType`, `property`, ... */
  params: Record<string, string>;
}

const RANK: Record<EngineIssueSeverity, number> = { error: 0, warn: 1, info: 2 };
const SEVERITY: Record<string, EngineIssueSeverity | undefined> = { error: 'error', warn: 'warn', info: 'info' };

const textOf = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const childrenOf = (node: Node, name: string): Node[] => {
  const value = node.get(name);
  return Array.isArray(value) ? (value as Node[]) : [];
};

// Every element that can own a report, by id, and the participant that shows each process.
function indexDefinitions(definitions: Node) {
  const byId = new Map<string, Node>();
  const participantOf = new Map<string, string>();
  const add = (node: Node) => {
    const id = textOf(node.get('id'));
    if (id) byId.set(id, node);
  };
  const addFlow = (container: Node) => {
    for (const child of childrenOf(container, 'flowElements')) {
      add(child);
      if (is(child, 'bpmn:SubProcess')) addFlow(child);
    }
  };
  for (const root of childrenOf(definitions, 'rootElements')) {
    add(root);
    if (is(root, 'bpmn:Process')) addFlow(root);
    if (is(root, 'bpmn:Collaboration')) {
      for (const participant of childrenOf(root, 'participants')) {
        add(participant);
        const processId = textOf((participant.get('processRef') as Node | undefined)?.get('id'));
        if (processId) participantOf.set(processId, textOf(participant.get('id')));
      }
    }
  }
  return { byId, participantOf };
}

const nameOf = (node: Node | undefined, fallback: string): string => textOf(node?.get('name')) || textOf(node?.get('id')) || fallback;

// Text values of a report's data: the property, the extension element and so on. Moddle nodes are not text.
function paramsOf(data: Record<string, unknown> | undefined): Record<string, string> {
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(data ?? {})) {
    if (key === 'type') continue;
    if (typeof value === 'string') params[key] = value;
    else if (Array.isArray(value) && value.every((item) => typeof item === 'string')) params[key] = value.join(', ');
  }
  return params;
}

/**
 * Issues of `definitions` for `target`, errors first. `version` is the declared engine version; it
 * defaults to `modeler:executionPlatformVersion` on `definitions`, then to the owner minimum.
 */
export async function lintDefinitions(
  definitions: unknown,
  target: ExecutionTarget,
  version?: EngineVersion,
): Promise<EngineIssue[]> {
  if (target === 'none') return [];
  const root = definitions as Node;
  const { byId, participantOf } = indexDefinitions(root);
  const declared = version ?? parseVersion(textOf((root as unknown as { $attrs?: Record<string, unknown> }).$attrs?.['modeler:executionPlatformVersion']));
  const config = configNameFor(target, declared, PLAN_CONFIGS);

  const linter = new Linter({ resolver: new StaticResolver(cache) });
  const reports = await linter.lint(root, { extends: [`plugin:camunda-compat/${config}`] });

  const issues: EngineIssue[] = [];
  for (const [rule, entries] of Object.entries(reports)) {
    for (const report of entries) {
      const severity = SEVERITY[report.category ?? 'error'];
      // A rule that crashed is a fault of the checker, not of the diagram.
      if (!severity) continue;
      const elementId = participantOf.get(report.id) ?? report.id;
      const owner = byId.get(report.id);
      const node = report.data?.node as Node | undefined;
      issues.push({
        elementId,
        entryIds: getEntryIds(report, elementId),
        code: typeof report.data?.type === 'string' ? report.data.type : rule,
        severity,
        rule: `camunda-compat/${rule.replace(/^.*\//, '')}`,
        message: report.message,
        params: {
          ...paramsOf(report.data),
          element: nameOf(owner, report.id),
          ...(node ? { elementType: node.$type } : {}),
        },
      });
    }
  }

  if (target === 'c7') {
    for (const finding of c7Findings(root, (node) => nameOf(node, ''))) {
      const id = textOf(finding.node.get('id'));
      issues.push({
        elementId: participantOf.get(id) ?? id,
        entryIds: finding.entryIds,
        code: finding.code,
        severity: C7_SEVERITY[finding.code],
        rule: `c7/${finding.code.slice('c7.'.length)}`,
        message: finding.message,
        params: finding.params,
      });
    }
  }

  return issues.sort((a, b) => RANK[a.severity] - RANK[b.severity]);
}
