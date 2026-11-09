// @ts-expect-error - untyped bpmn-js package
import { CamundaPlatformTooltipProvider, ZeebeTooltipProvider } from 'bpmn-js-properties-panel';
import type { ExecutionTarget } from '@/lib/bpmnModdle';
import { t, type PanelKey } from '@/i18n';

type Element = unknown;
type Help = (element: Element) => string;

export type PanelConfig = {
  layout: { groups: Record<string, { open: boolean }> };
  tooltip?: Record<string, unknown>;
  description: Record<string, Help>;
};

// Groups that start open, by panel group id. General is always open; the others are where a technical
// user looks first to make the step run (job type, assignee, topic, called decision or process).
const OPEN_GROUPS: Record<ExecutionTarget, string[]> = {
  none: ['general'],
  c8: ['general', 'taskDefinition', 'assignmentDefinition', 'calledDecision'],
  c7: ['general', 'CamundaPlatform__Implementation', 'CamundaPlatform__UserAssignment', 'CamundaPlatform__ExternalTask'],
};

// Panel entry id -> help text key. Entry ids are the panel's own, so a target only lists the ids its
// provider has. The value is read when the entry renders, so it follows the language.
// `documentation` is the element note, which the requirements document prints as the step's purpose; every target has it.
const NOTE_HELP: Record<string, PanelKey> = { documentation: 'panel.help.documentation' };
const HELP: Record<ExecutionTarget, Record<string, PanelKey>> = {
  none: { ...NOTE_HELP },
  c8: {
    ...NOTE_HELP,
    taskDefinitionType: 'panel.help.taskDefinitionType',
    assignmentDefinitionAssignee: 'panel.help.assignmentDefinitionAssignee',
    assignmentDefinitionCandidateGroups: 'panel.help.assignmentDefinitionCandidateGroups',
    messageSubscriptionCorrelationKey: 'panel.help.messageSubscriptionCorrelationKey',
    targetProcessId: 'panel.help.targetProcessId',
    decisionId: 'panel.help.decisionId',
    conditionExpression: 'panel.help.conditionExpression.c8',
    'multiInstance-inputCollection': 'panel.help.multiInstance-inputCollection',
    formId: 'panel.help.formId',
  },
  c7: {
    ...NOTE_HELP,
    externalTopic: 'panel.help.externalTopic',
    assignee: 'panel.help.assignee',
    candidateGroups: 'panel.help.candidateGroups',
    candidateUsers: 'panel.help.candidateUsers',
    formKey: 'panel.help.formKey',
    asynchronousContinuationBefore: 'panel.help.asynchronousContinuationBefore',
    historyTimeToLive: 'panel.help.historyTimeToLive',
    calledElement: 'panel.help.calledElement',
    conditionExpression: 'panel.help.conditionExpression.c7',
  },
};

/**
 * The `propertiesPanel` options of one execution target: which groups start open, the engine's own
 * tooltips (plain BPMN has none) and help text under the key fields. Spread into the modeler config.
 */
export function panelConfig(target: ExecutionTarget): PanelConfig {
  const groups: Record<string, { open: boolean }> = {};
  for (const id of OPEN_GROUPS[target]) groups[id] = { open: true };
  const description: Record<string, Help> = {};
  for (const [entry, key] of Object.entries(HELP[target])) description[entry] = () => t(key);
  const config: PanelConfig = { layout: { groups }, description };
  if (target === 'c8') config.tooltip = ZeebeTooltipProvider;
  if (target === 'c7') config.tooltip = CamundaPlatformTooltipProvider;
  return config;
}
