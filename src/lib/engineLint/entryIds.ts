// Which properties panel entries a lint report is about. Ported from `lib/utils/properties-panel.js`
// of @camunda/linting (MIT, Copyright (c) Camunda Services GmbH), for bpmn-js-properties-panel 5.54:
// the entry ids are the panel's own, so an upgrade of the panel must re-check them (they were
// checked against the live provider output of 5.54; the vitest setup cannot load the panel package, so
// the e2e of the checks UI is where they are pinned). Changes from upstream: no
// bpmnlint-utils (moddle `$instanceOf`), TypeScript types, the user task form reports map by what
// the panel shows (a missing property counts like an empty one), and a FEEL error on a Zeebe
// assignee or candidate group, and a user task without a form definition, get their entries.
import { ERROR_TYPES } from 'bpmnlint-plugin-camunda-compat/rules/utils/error-types';
import type { LintReport } from 'bpmnlint';
import { isArray } from 'min-dash';

/** A moddle element as the lint rules hand it out. */
export interface Node {
  $type: string;
  $parent?: Node;
  $instanceOf?: (type: string) => boolean;
  get(name: string): unknown;
}

type Data = {
  type?: string;
  node?: Node;
  extensionElement?: Node;
  property?: string;
  requiredProperty?: string | string[];
  requiredExtensionElement?: string | string[];
  dependentRequiredProperty?: string;
  propertiesName?: string;
  duplicatedProperty?: string;
  properties?: unknown[];
};

const T = ERROR_TYPES;
const TIMER_PROPERTIES = ['timeDate', 'timeDuration', 'timeCycle'];

export const is = (node: Node | undefined, type: string): boolean =>
  node !== undefined && (typeof node.$instanceOf === 'function' ? node.$instanceOf(type) : node.$type === type);

// What the panel counts as not set: the property is missing.
const isDefined = (value: unknown): boolean => value !== undefined && value !== null;

const LIST_PROPERTIES = [
  ['zeebe:Input', 'input'],
  ['zeebe:Output', 'output'],
  ['zeebe:Property', 'extensionProperty'],
  ['zeebe:Header', 'header'],
] as const;

/**
 * Entry ids of the panel for `report`; empty when the report has no field to jump to.
 * `id` prefixes the ids of list items: the element the panel shows (the participant for a process).
 */
export function getEntryIds(report: LintReport, id: string = report.id): string[] {
  const data = (report.data ?? {}) as Data;
  const { path } = report;

  if (report.propertiesPanel?.entryIds) return report.propertiesPanel.entryIds;

  const fixed = fixedEntry(data);
  if (fixed) return [fixed];

  if (isPropertyError(data, 'cancelRemainingInstances', 'bpmn:AdHocSubProcess')) return ['cancelRemainingInstances'];

  const form = formEntry(data);
  if (form) return [form];

  if (isPropertyError(data, 'body', 'zeebe:UserTaskForm')) return ['formConfiguration'];

  if (isPropertyValueDuplicatedError(data, 'values', 'key', 'zeebe:TaskHeaders')) {
    const { node, properties = [], propertiesName = '' } = data;
    const nodeParent = node?.$parent;
    if (node && nodeParent && is(nodeParent, 'zeebe:ExecutionListener')) {
      const listenerIndex = listOf(nodeParent.$parent, 'listeners').indexOf(nodeParent);
      return properties.map(
        (property) => `${id}-executionListener-${listenerIndex}-headers-header-${listOf(node, propertiesName).indexOf(property)}-key`,
      );
    }
    return properties.map((property) => `${id}-header-${listOf(node, propertiesName).indexOf(property)}-key`);
  }

  if (isExtensionElementNotAllowedError(data, 'zeebe:Properties') && data.extensionElement) {
    return listOf(data.extensionElement, 'zeebe:properties').map((_, index) => `${id}-extensionProperty-${index}-name`);
  }

  if (isExtensionElementNotAllowedError(data, 'zeebe:UserTask') || isExtensionElementRequiredError(data, 'zeebe:UserTask')) {
    return ['userTaskImplementation'];
  }

  if (isExtensionElementNotAllowedError(data, 'zeebe:FormDefinition', 'bpmn:StartEvent')) return ['formType'];

  if (isPropertyError(data, 'conditionExpression', 'bpmn:SequenceFlow')) return ['conditionExpression'];
  if (isPropertyError(data, 'completionCondition', 'bpmn:MultiInstanceLoopCharacteristics')) return ['multiInstance-completionCondition'];
  if (isPropertyError(data, 'completionCondition', 'bpmn:AdHocSubProcess')) return ['completionCondition'];

  const timer = timerEntry(data);
  if (timer) return [timer];

  // List items sit at `<list>/<index>/<property>` in the path.
  const leaf = path?.[path.length - 2];
  for (const [type, prefix] of LIST_PROPERTIES) {
    const property = getPropertyName(data);
    if (isType(data, type) && property) return [`${id}-${prefix}-${leaf}-${property}`];
  }

  if (isType(data, 'zeebe:LoopCharacteristics')) return [`multiInstance-${getPropertyName(data)}`];

  if (isExpressionValueNotAllowedError(data, 'dueDate', 'zeebe:TaskSchedule')) return ['taskScheduleDueDate'];
  if (isExpressionValueNotAllowedError(data, 'followUpDate', 'zeebe:TaskSchedule')) return ['taskScheduleFollowUpDate'];

  if (isExtensionElementNotAllowedError(data, 'zeebe:TaskSchedule', 'bpmn:UserTask') && data.extensionElement) {
    const schedule = data.extensionElement;
    return [
      ...(schedule.get('dueDate') ? ['taskScheduleDueDate'] : []),
      ...(schedule.get('followUpDate') ? ['taskScheduleFollowUpDate'] : []),
    ];
  }

  if (
    isExpressionValueNotAllowedError(data, 'priority', 'zeebe:PriorityDefinition') ||
    isExtensionElementNotAllowedError(data, 'zeebe:PriorityDefinition', 'bpmn:UserTask')
  ) {
    return ['priorityDefinitionPriority'];
  }
  if (isExtensionElementNotAllowedError(data, 'zeebe:JobPriorityDefinition')) return ['jobPriorityDefinitionPriority'];
  if (isPropertyError(data, 'propagateAllParentVariables', 'zeebe:CalledElement')) return ['propagateAllParentVariables'];

  if (isPropertyError(data, 'name', 'bpmn:LinkEventDefinition') || isElementPropertyValueDuplicated(data, 'name', 'bpmn:LinkEventDefinition')) {
    return ['linkName'];
  }
  if (isPropertyError(data, 'waitForCompletion', 'bpmn:CompensateEventDefinition')) return ['waitForCompletion'];

  if (isPropertyError(data, 'type', 'zeebe:ExecutionListener')) return [`${id}-executionListener-${leaf}-listenerType`];
  if (isPropertyError(data, 'eventType', 'zeebe:ExecutionListener')) return [`${id}-executionListener-${leaf}-eventType`];

  if (isPropertyValuesDuplicatedError(data, 'zeebe:ExecutionListeners')) {
    const { properties = [], propertiesName = '', node } = data;
    return properties.map((property) => `${id}-executionListener-${listOf(node, propertiesName).indexOf(property)}-listenerType`);
  }

  if (isPropertyError(data, 'type', 'zeebe:TaskListener')) return [`${id}-taskListener-${leaf}-listenerType`];

  if (isPropertyError(data, 'bindingType')) return ['bindingType'];
  if (isPropertyError(data, 'businessId')) return ['businessId'];
  if (isPropertyError(data, 'versionTag') || isExtensionElementNotAllowedError(data, 'zeebe:VersionTag')) return ['versionTag'];

  // Dependent property errors first, then property errors.
  if (isPropertyDependentRequiredError(data, 'outputCollection', 'zeebe:AdHoc')) return ['adHocOutputCollection'];
  if (isPropertyDependentRequiredError(data, 'outputElement', 'zeebe:AdHoc')) return ['adHocOutputElement'];
  if (isPropertyError(data, 'outputCollection', 'zeebe:AdHoc')) return ['adHocOutputCollection'];
  if (isPropertyError(data, 'outputElement', 'zeebe:AdHoc')) return ['adHocOutputElement'];

  // Rules that report a path without data (bpmnlint/conditional-event).
  if (path && path.length > 0 && !data.type && path[path.length - 1] === 'condition') return ['condition'];

  return [];
}

// Reports whose entry does not depend on the element: first match wins, as upstream.
function fixedEntry(data: Data): string | undefined {
  if (isPropertyError(data, 'isExecutable')) return 'isExecutable';
  if (isExtensionElementRequiredError(data, 'zeebe:CalledDecision', 'bpmn:BusinessRuleTask')) return 'businessRuleImplementation';
  if (isExtensionElementRequiredError(data, 'zeebe:Script', 'bpmn:ScriptTask')) return 'scriptImplementation';
  // Not upstream: no form definition on a user task. The form type select is the field that adds one.
  if (isExtensionElementRequiredError(data, 'zeebe:FormDefinition', 'bpmn:UserTask')) return 'formType';
  if (isPropertyError(data, 'errorRef')) return 'errorRef';
  if (isPropertyError(data, 'escalationRef')) return 'escalationRef';
  if (isPropertyError(data, 'messageRef')) return 'messageRef';
  if (isPropertyError(data, 'signalRef')) return 'signalRef';
  if (isPropertyError(data, 'historyTimeToLive')) return 'historyTimeToLive';
  if (isPropertyError(data, 'decisionId', 'zeebe:CalledDecision')) return 'decisionId';
  if (isPropertyError(data, 'resultVariable')) return 'resultVariable';
  if (isPropertyError(data, 'expression', 'zeebe:Script')) return 'scriptExpression';
  if (isPropertyError(data, 'errorCode', 'bpmn:Error')) return 'errorCode';
  if (isPropertyError(data, 'escalationCode', 'bpmn:Escalation')) return 'escalationCode';
  if (isPropertyError(data, 'name', 'bpmn:Message')) return 'messageName';
  if (isPropertyError(data, 'name', 'bpmn:Signal')) return 'signalName';
  if (
    isExtensionElementRequiredError(data, 'zeebe:LoopCharacteristics', 'bpmn:MultiInstanceLoopCharacteristics') ||
    isPropertyError(data, 'inputCollection', 'zeebe:LoopCharacteristics')
  ) {
    return 'multiInstance-inputCollection';
  }
  if (isPropertyDependentRequiredError(data, 'outputCollection', 'zeebe:LoopCharacteristics')) return 'multiInstance-outputCollection';
  if (isPropertyDependentRequiredError(data, 'outputElement', 'zeebe:LoopCharacteristics')) return 'multiInstance-outputElement';
  if (isExtensionElementRequiredError(data, 'zeebe:CalledElement', 'bpmn:CallActivity') || isPropertyError(data, 'processId', 'zeebe:CalledElement')) {
    return 'targetProcessId';
  }
  if (isExtensionElementRequiredError(data, 'zeebe:TaskDefinition') || isPropertyError(data, 'type', 'zeebe:TaskDefinition')) {
    return 'taskDefinitionType';
  }
  if (isPropertyError(data, 'retries', 'zeebe:TaskDefinition')) return 'taskDefinitionRetries';
  if (isExtensionElementRequiredError(data, 'zeebe:Subscription') || isPropertyError(data, 'correlationKey', 'zeebe:Subscription')) {
    return 'messageSubscriptionCorrelationKey';
  }
  // Not upstream: the assignment fields of a Zeebe user task (gap found by the S0 spike).
  if (isPropertyError(data, 'assignee', 'zeebe:AssignmentDefinition')) return 'assignmentDefinitionAssignee';
  if (isPropertyError(data, 'candidateGroups', 'zeebe:AssignmentDefinition')) return 'assignmentDefinitionCandidateGroups';
  if (isPropertyError(data, 'candidateUsers', 'zeebe:AssignmentDefinition')) return 'assignmentDefinitionCandidateUsers';
  return undefined;
}

const FORM_ENTRIES: Record<string, string> = { formId: 'formId', externalReference: 'externalReference', formKey: 'customFormKey' };
// The order in which the panel looks for the form type.
const FORM_ORDER = ['formId', 'externalReference', 'formKey'];

// User task form reports. The panel shows one form entry per form definition: the one of the first
// property that is defined (formId, externalReference, formKey), or only `formType` while none is.
// A report about a property that is missing therefore points at what the panel shows, not at an entry
// that does not exist yet (upstream tests for an empty string and skips a missing property).
function formEntry(data: Data): string | undefined {
  if (data.type === T.PROPERTY_DEPRECATED && isPropertyError(data, 'formKey', 'zeebe:FormDefinition')) return 'formType';
  const { node } = data;
  if (!node || !is(node, 'zeebe:FormDefinition')) return undefined;
  const property = getPropertyName(data);
  const required = isArray(data.requiredProperty) ? data.requiredProperty : typeof property === 'string' ? [property] : [];
  if (required.length === 0 || !required.every((name) => FORM_ENTRIES[name] !== undefined)) return undefined;
  for (const name of FORM_ORDER) {
    if (required.includes(name) && isDefined(node.get(name))) return FORM_ENTRIES[name];
  }
  return 'formType';
}

function timerEntry(data: Data): string | undefined {
  if (TIMER_PROPERTIES.some((property) => isOneOfPropertiesRequiredError(data, property, 'bpmn:TimerEventDefinition'))) {
    return 'timerEventDefinitionType';
  }
  const value = TIMER_PROPERTIES.some(
    (property) =>
      isExpressionRequiredError(data, property, 'bpmn:FormalExpression') ||
      isExpressionValueNotAllowedError(data, property, 'bpmn:FormalExpression'),
  );
  if (value) return 'timerEventDefinitionValue';
  if (TIMER_PROPERTIES.some((property) => isPropertyError(data, property, 'bpmn:TimerEventDefinition'))) return 'timerEventDefinitionType';
  return undefined;
}

const listOf = (node: Node | undefined, name: string): unknown[] => {
  const value = node?.get(name);
  return Array.isArray(value) ? value : [];
};

function isExtensionElementNotAllowedError(data: Data, extensionElement: string, type?: string): boolean {
  return data.type === T.EXTENSION_ELEMENT_NOT_ALLOWED && is(data.extensionElement, extensionElement) && (!type || is(data.node, type));
}

function isExtensionElementRequiredError(data: Data, required: string, type?: string): boolean {
  const names = data.requiredExtensionElement;
  return (
    data.type === T.EXTENSION_ELEMENT_REQUIRED &&
    (isArray(names) ? names.includes(required) : names === required) &&
    (!type || is(data.node, type))
  );
}

function isPropertyDependentRequiredError(data: Data, property: string, type?: string): boolean {
  return data.type === T.PROPERTY_DEPENDENT_REQUIRED && data.dependentRequiredProperty === property && (!type || is(data.node, type));
}

function isPropertyError(data: Data, property: string, type?: string): boolean {
  return getPropertyName(data) === property && (!type || is(data.node, type));
}

function getPropertyName(data: Data): string | string[] | undefined {
  return data.type === T.PROPERTY_REQUIRED ? data.requiredProperty : data.property;
}

function isType(data: Data, type: string): boolean {
  return data.node !== undefined && is(data.node, type);
}

function isOneOfPropertiesRequiredError(data: Data, property: string, type?: string): boolean {
  return (
    data.type === T.PROPERTY_REQUIRED &&
    isArray(data.requiredProperty) &&
    data.requiredProperty.includes(property) &&
    (!type || is(data.node, type))
  );
}

function isPropertyValueDuplicatedError(data: Data, propertiesName: string, duplicated: string, type?: string): boolean {
  return (
    data.type === T.PROPERTY_VALUE_DUPLICATED &&
    data.propertiesName === propertiesName &&
    data.duplicatedProperty === duplicated &&
    (!type || is(data.node, type))
  );
}

function isPropertyValuesDuplicatedError(data: Data, type?: string): boolean {
  return data.type === T.PROPERTY_VALUES_DUPLICATED && (!type || is(data.node, type));
}

function isExpressionRequiredError(data: Data, property: string, type?: string): boolean {
  return data.type === T.EXPRESSION_REQUIRED && data.property === property && (!type || is(data.node, type));
}

function isExpressionValueNotAllowedError(data: Data, property: string, type?: string): boolean {
  return data.type === T.EXPRESSION_VALUE_NOT_ALLOWED && data.property === property && (!type || is(data.node, type));
}

function isElementPropertyValueDuplicated(data: Data, property: string, type?: string): boolean {
  return data.type === T.ELEMENT_PROPERTY_VALUE_DUPLICATED && data.duplicatedProperty === property && (!type || is(data.node, type));
}
