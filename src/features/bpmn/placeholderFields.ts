import { MARKER, PLACEHOLDER } from '@/lib/enginePlaceholders';
import { t } from '@/i18n';

/*
 * Shows the user which fields of the selected step still hold a placeholder: the entry gets
 * `data-placeholder` (amber input) and its group header gets `data-placeholder-label` (the "placeholder"
 * chip), both drawn by styles/bpmn-chrome.css. Read-only: it only looks at the `bpmnStudio.placeholder` tokens
 * of the element (see lib/enginePlaceholders) and at what the panel's fields hold right now, so a field
 * the user already replaced is no longer marked.
 */

type Moddle = {
  $type?: string;
  id?: string;
  processRef?: Moddle;
  sourceRef?: Moddle;
  extensionElements?: { values?: Moddle[] };
  properties?: { name?: string; value?: string }[];
  values?: { name?: string; value?: string }[];
};
export type PanelElement = { id?: string; type?: string; businessObject?: Moddle };

type Field = { entry: string; values: readonly string[] };

const c7 = PLACEHOLDER.c7;
const c8 = PLACEHOLDER.c8;
const TIMER_VALUES = [PLACEHOLDER.timer, ...Object.values(PLACEHOLDER.timerOf)];

function tokensOf(bo: Moddle | undefined): { tokens: string[]; engine: 'c7' | 'c8' } | null {
  for (const holder of bo?.extensionElements?.values ?? []) {
    const engine = holder.$type === 'zeebe:Properties' ? 'c8' : holder.$type === 'camunda:Properties' ? 'c7' : null;
    if (!engine) continue;
    const item = (holder.properties ?? holder.values ?? []).find((entry) => entry.name === MARKER);
    if (item?.value) return { tokens: item.value.split(';').filter(Boolean), engine };
  }
  return null;
}

// A token names what was filled; each one stands for the entries of the panel that show it.
function fieldsOf(token: string, engine: 'c7' | 'c8'): Field[] {
  const [head, ...rest] = token.split(':');
  const kind = head.split('.')[0];
  switch (kind) {
    case 'implementation':
      return engine === 'c7'
        ? [
            { entry: 'externalTopic', values: [c7.topic] },
            { entry: 'expression', values: [c7.expression] },
          ]
        : [
            { entry: 'taskDefinitionType', values: [c8.jobType] },
            { entry: 'decisionId', values: [c8.decisionId] },
            { entry: 'resultVariable', values: [c8.scriptResult] },
          ];
    case 'script':
      return engine === 'c7'
        ? [{ entry: 'scriptValue', values: [c7.script] }]
        : [
            { entry: 'scriptExpression', values: [c8.script] },
            { entry: 'scriptResultVariable', values: [c8.scriptResult] },
          ];
    case 'timer':
      return [{ entry: 'timerEventDefinitionValue', values: TIMER_VALUES }];
    case 'loop':
      return [{ entry: 'multiInstance-inputCollection', values: [c8.inputCollection] }];
    case 'key':
      return [{ entry: 'messageSubscriptionCorrelationKey', values: [c8.correlationKey] }];
    case 'historyTimeToLive':
      return [{ entry: 'historyTimeToLive', values: [c7.historyTimeToLive] }];
    case 'message':
    case 'signal':
    case 'error':
    case 'escalation': {
      // `<kind>:<rootId>:<name>[:<code>]`, name and code URI-encoded.
      const [, name = '', code = ''] = rest;
      const decode = (value: string) => {
        try {
          return decodeURIComponent(value);
        } catch {
          return value;
        }
      };
      const fields: Field[] = [{ entry: `${kind}Name`, values: [decode(name)] }];
      if (code) fields.push({ entry: `${kind}Code`, values: [decode(code)] });
      return fields;
    }
    default:
      return [];
  }
}

// Fields to check for the element now in the panel: its own tokens, and for a sequence flow the condition its
// source (the gateway) marked for it.
function fieldsFor(element: PanelElement | undefined): Field[] {
  let bo = element?.businessObject;
  if (bo?.processRef) bo = bo.processRef;
  const own = tokensOf(bo);
  const fields = own ? own.tokens.flatMap((token) => fieldsOf(token, own.engine)) : [];
  const source = bo?.sourceRef ? tokensOf(bo.sourceRef) : null;
  if (source && bo?.id) {
    const mine = source.tokens.some((token) => token === `condition:${bo.id}`);
    if (mine) fields.push({ entry: 'conditionExpression', values: [c7.condition, c8.condition] });
  }
  return fields;
}

// What an entry shows: a plain input, or a FEEL editor.
function shownValue(entry: Element): string | null {
  const input = entry.querySelector<HTMLInputElement | HTMLTextAreaElement>('input:not([type=checkbox]), textarea');
  if (input) return input.value.trim();
  const editor = entry.querySelector('.cm-content');
  return editor ? (editor.textContent ?? '').trim() : null;
}

const GROUP = '.bio-properties-panel-group';
const GROUP_HEADER = '.bio-properties-panel-group-header';

/** Marks the entries of `panel` that hold a placeholder of `element`, and the headers of their groups. */
export function markPlaceholderFields(panel: Element, element: PanelElement | undefined): void {
  const fields = fieldsFor(element);
  const marked = new Set<Element>();
  const groups = new Set<Element>();
  for (const { entry, values } of fields) {
    for (const node of panel.querySelectorAll(`[data-entry-id="${entry}"]`)) {
      const shown = shownValue(node);
      if (shown === null || !values.includes(shown)) continue;
      marked.add(node);
      const group = node.closest(GROUP);
      if (group) groups.add(group);
    }
  }
  for (const node of panel.querySelectorAll('[data-placeholder]')) {
    if (!marked.has(node)) node.removeAttribute('data-placeholder');
  }
  for (const node of marked) node.setAttribute('data-placeholder', 'true');
  for (const header of panel.querySelectorAll(`${GROUP_HEADER}[data-placeholder-label]`)) {
    if (!groups.has(header.closest(GROUP) as Element)) header.removeAttribute('data-placeholder-label');
  }
  for (const group of groups) group.querySelector(GROUP_HEADER)?.setAttribute('data-placeholder-label', t('placeholder.field'));
}
