import type { RichGraph } from './richGraphSchema';
import type { NormalizeWarning } from './richGraphNormalize';
import { t } from '../i18n';
import type { SemanticIssue } from './semanticValidate';

// Replaces whole-word ids with the element's name so users read "Review", not
// "task_3f". Ids without a name stay, so nothing becomes blank.
export function withElementNames(message: string, graph: RichGraph | null): string {
  if (!graph) return message;
  const named = new Map<string, string>();
  const add = (item: { id: string; name?: string }) => {
    if (item.name?.trim()) named.set(item.id, item.name.trim());
  };
  graph.elements.forEach(add);
  (graph.pools ?? []).forEach(add);
  (graph.lanes ?? []).forEach(add);
  // A flow has a label, not a name.
  for (const flow of graph.flows) if (flow.label?.trim()) named.set(flow.id, flow.label.trim());
  const ids = [...named.keys()].sort((a, b) => b.length - a.length);
  if (ids.length === 0) return message;
  const escaped = ids.map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  // Ids contain letters, digits, _ and -; a word boundary would split on '-'.
  const re = new RegExp(`(?<![\\w-])(?:${escaped.join('|')})(?![\\w-])`, 'g');
  return message.replace(re, (id) => `"${named.get(id)}"`);
}

export function kindLabel(type: string): string {
  const kind = type.replace('bpmn:', '');
  if (kind === 'StartEvent') return t('kind.start');
  if (kind === 'EndEvent') return t('kind.end');
  if (kind.endsWith('Event')) return t('kind.event');
  if (kind.endsWith('Task') || kind === 'Task') return t('kind.step');
  if (kind.endsWith('Gateway')) return t('kind.decision');
  if (kind === 'SubProcess' || kind === 'Transaction' || kind === 'AdHocSubProcess' || kind === 'CallActivity') return t('kind.subprocess');
  if (kind === 'TextAnnotation') return t('kind.note');
  if (kind.startsWith('DataObject') || kind === 'DataStoreReference') return t('kind.data');
  if (kind === 'Group') return t('kind.group');
  return t('kind.element');
}

// Normalize repairs that only tidy structure; they are logged, never shown.
const COSMETIC_CODES = new Set([
  'lane-order',
  'lane-parent',
  'missing-lane',
  'orphan-lane',
  'kind-fix',
  'missing-pool',
  'orphan-pool',
  'pool-by-name',
  'message-same-pool',
  'sequence-cross-pool',
  'boundary-lane',
  'duplicate-id',
  'ref-created',
]);

// Repairs that drop or move content stay visible, as one plain sentence.
// Pass the graph the warnings came from so removed ids still resolve to names.
export function friendlyNormalizeWarning(
  warning: NormalizeWarning,
  graph: RichGraph | null,
): { text: string; visible: boolean } {
  if (COSMETIC_CODES.has(warning.code)) return { text: warning.message, visible: false };
  // Messages open with "<kind> <id>:"; the id is the element the repair touched.
  const id = /^(?:element|flow|lane) ([^:\s]+):/.exec(warning.message)?.[1] ?? '';
  const name = (fallback = id) => withElementNames(fallback, graph);
  const quoted = (value: string) => {
    const named = name(value);
    return named.startsWith('"') ? named : `"${named}"`;
  };
  // An empty id has nothing to quote, so the sentence gets a generic subject.
  const subject = () => (id ? quoted(id) : t('friendly.anElement'));
  switch (warning.code) {
    case 'dangling-flow':
      return { text: t('friendly.danglingFlow'), visible: true };
    case 'flow-cross-subprocess':
      return { text: t('friendly.flowCrossSubprocess'), visible: true };
    case 'subprocess-unknown':
      return { text: t('friendly.subprocessUnknown', { subject: subject() }), visible: true };
    case 'subprocess-cycle':
      return { text: t('friendly.subprocessCycle', { subject: subject() }), visible: true };
    case 'boundary-unknown-host':
      return {
        text: t('friendly.boundaryUnknownHost', {
          subject: id ? t('friendly.boundaryEvent', { name: quoted(id) }) : t('friendly.aBoundaryEvent'),
        }),
        visible: true,
      };
    case 'boundary-in-subprocess':
      return {
        text: t('friendly.boundaryInSubprocess', {
          subject: id ? t('friendly.boundaryEvent', { name: quoted(id) }) : t('friendly.aBoundaryEvent'),
        }),
        visible: true,
      };
    case 'message-demoted':
      return { text: t('friendly.messageDemoted'), visible: true };
    case 'pool-emptied': {
      const poolId = /^pool ([^:\s]+):/.exec(warning.message)?.[1] ?? '';
      const poolName = graph?.pools?.find((pool) => pool.id === poolId)?.name || poolId;
      return { text: t('friendly.poolEmptied', { name: poolName }), visible: true };
    }
    case 'group-missing':
      return { text: t('friendly.groupMissing', { subject: subject() }), visible: true };
    case 'lane-parent-cycle':
      return {
        text: t('friendly.laneParentCycle', {
          subject: id ? t('friendly.lane', { name: quoted(id) }) : t('friendly.aLane'),
        }),
        visible: true,
      };
    case 'link-unpaired': {
      if (id) return { text: t('friendly.linkNoName', { name: quoted(id) }), visible: true };
      const linkName = /^link (.+?): /.exec(warning.message)?.[1] ?? '';
      return { text: t('friendly.linkUnpaired', { name: linkName }), visible: true };
    }
    case 'ref-invalid':
      return { text: t('friendly.refInvalid', { subject: subject() }), visible: true };
    case 'script-misplaced':
      return { text: t('friendly.scriptMisplaced', { subject: subject() }), visible: true };
    case 'interrupting-misplaced':
      return { text: t('friendly.interruptingMisplaced', { subject: subject() }), visible: true };
    case 'interrupting-forced':
      return { text: t('friendly.interruptingForced', { subject: subject() }), visible: true };
    case 'gateway-flag-misplaced':
      return {
        text: t(
          warning.message.includes('must instantiate')
            ? 'friendly.gatewayParallelNeedsInstantiate'
            : 'friendly.gatewayFlagMisplaced',
          { subject: subject() },
        ),
        visible: true,
      };
    default:
      return {
        text: t('friendly.autoFixed', { message: withElementNames(warning.message, graph) }),
        visible: true,
      };
  }
}

// Display text for a semantic issue. The issue's own English message stays as is:
// it is the text fed back to the model. Unknown codes show that message.
export function friendlyIssue(
  issue: Pick<SemanticIssue, 'code' | 'message' | 'elementId' | 'flowId'>,
  graph: RichGraph | null,
): string {
  const id = issue.elementId ?? '';
  const scope = () => {
    const match = /^(pool|process) (.*) has (?:no|\d+) (?:start|end) events?$/.exec(issue.message);
    // A process without pools is the whole diagram, so its id says nothing to the reader.
    if (match?.[1] !== 'pool') return t('semantic.scopeProcess');
    // The pool's own name is quoted here; an id is quoted later, with its name.
    const named = withElementNames(match[2], graph);
    return t('semantic.scopePool', { name: named.startsWith('"') ? named : `"${match[2]}"` });
  };
  // An unnamed element would show its raw id: say "unnamed" instead.
  const labelOf = (elementId: string) =>
    graph?.elements.some((element) => element.id === elementId && !element.name?.trim())
      ? t('semantic.unnamed')
      : elementId;
  const label = labelOf(id);
  let text: string | null = null;
  switch (issue.code) {
    case 'no-start':
      text = t('semantic.noStart', { scope: scope() });
      break;
    case 'multiple-start':
      text = t('semantic.multipleStart', {
        scope: scope(),
        n: /has (\d+) start events$/.exec(issue.message)?.[1] ?? '',
      });
      break;
    case 'no-end':
      text = t('semantic.noEnd', { scope: scope() });
      break;
    case 'timer-no-detail':
      if (id) text = t('semantic.timerNoDetail', { id: label });
      break;
    case 'conditional-no-condition':
      if (id) text = t('semantic.conditionalNoCondition', { id: label });
      break;
    case 'boundary-no-trigger':
      if (id) text = t('semantic.boundaryNoTrigger', { id: label });
      break;
    case 'degenerate-gateway':
      if (id) text = t('semantic.degenerateGateway', { id: label });
      break;
    case 'unlabeled-branch': {
      const n = /has (\d+) of /.exec(issue.message)?.[1];
      if (id && n) text = t('semantic.unlabeledBranch', { id: label, n });
      break;
    }
    case 'gateway-no-in':
      if (id) text = t('semantic.gatewayNoIn', { id: label });
      break;
    case 'gateway-no-out':
      if (id) text = t('semantic.gatewayNoOut', { id: label });
      break;
    case 'black-box-content': {
      const lane = /^pool (.+) is a black box and cannot own lane (.+)$/.exec(issue.message);
      if (lane) text = t('semantic.blackBoxLane', { pool: lane[1], lane: lane[2] });
      else if (id) text = t('semantic.blackBoxElement', { id });
      break;
    }
    case 'event-gateway-target': {
      const target = /^\S+ event-based gateway leads to \S+ (\S+);/.exec(issue.message)?.[1];
      if (id && target) text = t('semantic.eventGatewayTarget', { id, target });
      break;
    }
    case 'event-gateway-instantiate':
      if (id) text = t('semantic.eventGatewayInstantiate', { id });
      break;
    case 'cancel-outside-transaction':
      if (id) text = t(issue.message.includes('boundary') ? 'semantic.cancelBoundary' : 'semantic.cancelEnd', { id });
      break;
    case 'invalid-ref': {
      const subject = issue.elementId ?? issue.flowId;
      const kinds = /^(?:flow )?\S+ must point to a (\w+), but \S+ is a (\w+)$/.exec(issue.message);
      if (subject && kinds) text = t('semantic.refWrongKind', { id: subject, expected: kinds[1], found: kinds[2] });
      else if (subject && /cannot point to a root element$/.test(issue.message)) text = t('semantic.refNotAllowed', { id: subject });
      break;
    }
    case 'dangling-ref': {
      const subject = issue.elementId ?? issue.flowId;
      const missing = /^(?:flow )?\S+ points to missing (\w+) (\S+)$/.exec(issue.message);
      if (subject && missing) text = t('semantic.refMissing', { id: subject, kind: missing[1], ref: missing[2] });
      break;
    }
    case 'link-unpaired': {
      const pairing = /^link (.+) needs exactly one throw and one catch, found (\d+) throw \/ (\d+) catch$/.exec(
        issue.message,
      );
      if (pairing) text = t('semantic.linkPairing', { name: pairing[1], throws: pairing[2], catches: pairing[3] });
      else if (id) text = t('semantic.linkNoName', { id: label });
      break;
    }
    case 'invalid-event-subprocess':
      if (id) text = t('semantic.eventSubprocessType', { id: label });
      break;
    case 'event-subprocess-start': {
      const found = /^\S+ event subprocess needs exactly one start event, found (\d+)$/.exec(issue.message)?.[1];
      const owner = /^(\S+) event subprocess start needs a trigger definition$/.exec(issue.message)?.[1];
      if (found && id) text = t('semantic.eventSubprocessStart', { id: label, n: found });
      else if (owner) text = t('semantic.eventSubprocessTrigger', { id: labelOf(owner) });
      break;
    }
    case 'event-subprocess-flow':
      if (id) text = t('semantic.eventSubprocessFlow', { id: label });
      break;
    case 'link-cross-pool': {
      const match = /^link (.+) pairs events in different pools \((.*) -> (.*)\)$/.exec(issue.message);
      if (match) text = t('semantic.linkCrossPool', { name: match[1], from: match[2], to: match[3] });
      break;
    }
  }
  return withElementNames(text ?? issue.message, graph);
}

// "bpmn:ChoreographyTask" -> "choreography task".
function humanType(type: string): string {
  return type.replace(/^bpmn:/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const DEFINITIONS_KEY = {
  imports: 'skipped.defs.imports',
  relationships: 'skipped.defs.relationships',
  extensions: 'skipped.defs.extensions',
  extensionElements: 'skipped.defs.extensions',
} as const;

// Display text for an importer note (`skipped` or `warnings`). The note itself stays as the importer
// wrote it, for diagnostics and tests; an entry nobody maps keeps its text, with names resolved.
export function friendlyImportEntry(
  entry: string,
  graph: RichGraph | null,
  names: Readonly<Record<string, string>> = {},
): string {
  const attribute =
    /^(<[^>]*>) attribute skipped: its prefix "([^"]*)" has no namespace declaration, the element is kept(?: \(line \d+\))?$/.exec(
      entry,
    );
  if (attribute) return t('skipped.attribute', { tag: attribute[1], prefix: attribute[2] });
  const unknown = /^(<[^>]*>) skipped: unknown content inside a typed element(?: \(line \d+\))?$/.exec(entry);
  if (unknown) return t('skipped.unknownContent', { tag: unknown[1] });
  const noLanes = /^pool (.+) had no lanes; added \S+$/.exec(entry);
  if (noLanes) return withElementNames(t('skipped.laneAdded', { pool: `"${noLanes[1]}"` }), graph);
  const category = /^element (\S+) references a category without a group$/.exec(entry);
  if (category) return withElementNames(t('skipped.categoryNoGroup', { subject: category[1] }), graph);

  const skipped = /^(\S+) (\S+) skipped: (.+)$/.exec(entry);
  if (skipped) {
    const [, type, id, reason] = skipped;
    const kind = capitalize(humanType(type));
    const quoted = `"${names[id] ?? id}"`;
    if (type === 'bpmn:Definitions') {
      const key = /^(\w+) is not preserved$/.exec(reason)?.[1] as keyof typeof DEFINITIONS_KEY | undefined;
      if (key && DEFINITIONS_KEY[key]) return t('skipped.definitions', { what: t(DEFINITIONS_KEY[key]) });
    }
    if (reason === 'unsupported BPMN element' || reason === 'unsupported artifact') {
      return t('skipped.unsupported', { kind, id: quoted });
    }
    if (reason === 'a diagram of black boxes has no process to hold it') {
      return t('skipped.noProcess', { kind, id: quoted });
    }
    if (reason === 'its own properties are not preserved') return t('skipped.laneSet', { id: quoted });
    const foreign = /^foreign content <(.+)> is not preserved$/.exec(reason)?.[1];
    if (foreign) return withElementNames(t('skipped.foreign', { tag: `<${foreign}>`, id: names[id] ? quoted : id }), graph);
    if (/^references skipped element \S+$/.test(reason)) return t('skipped.connection', { id: quoted });
    const multiple = /^(\d+) event definitions/.exec(reason)?.[1];
    if (multiple) return t('skipped.multipleEvent', { id: quoted, n: multiple });
    const definition = /^unsupported event definition (\w+)$/.exec(reason)?.[1];
    if (definition) return t('skipped.eventDefinition', { id: quoted, name: definition });
  }
  return withElementNames(entry, graph);
}

// The same text more than once (two connections cut for the same reason) shows once with its count.
export function collapseRepeats(messages: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const message of messages) counts.set(message, (counts.get(message) ?? 0) + 1);
  return [...counts].map(([text, n]) => (n > 1 ? t('friendly.repeated', { text, n }) : text));
}
