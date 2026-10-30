import { isSubprocessType, type NodeType } from '../graphSchema';
import type { Ext } from '../extFormat';
import type { RichGraphElement } from '../richGraphSchema';
import type { ImportContext, RawFlow, Scope } from './context';
import { documentationOf } from './documentation';
import { parseEventDefinition, parseLoop } from './events';
import { firstLine, list, ref, refId, refs, text, type ModdleElement } from './xml';

const SUPPORTED_NODES: Record<string, true> = {
  'bpmn:StartEvent': true,
  'bpmn:EndEvent': true,
  'bpmn:Task': true,
  'bpmn:UserTask': true,
  'bpmn:ServiceTask': true,
  'bpmn:ScriptTask': true,
  'bpmn:ManualTask': true,
  'bpmn:SendTask': true,
  'bpmn:ReceiveTask': true,
  'bpmn:BusinessRuleTask': true,
  'bpmn:ExclusiveGateway': true,
  'bpmn:InclusiveGateway': true,
  'bpmn:ComplexGateway': true,
  'bpmn:ParallelGateway': true,
  'bpmn:EventBasedGateway': true,
  'bpmn:IntermediateThrowEvent': true,
  'bpmn:IntermediateCatchEvent': true,
  'bpmn:SubProcess': true,
  'bpmn:Transaction': true,
  'bpmn:AdHocSubProcess': true,
  'bpmn:CallActivity': true,
  'bpmn:BoundaryEvent': true,
  'bpmn:DataObjectReference': true,
};

const ARTIFACT_NODES: Record<string, true> = {
  'bpmn:TextAnnotation': true,
  'bpmn:DataStoreReference': true,
  'bpmn:DataObjectReference': true,
  'bpmn:Group': true,
};

const FLOW_TYPES: Record<string, 'sequence' | 'message' | 'association'> = {
  'bpmn:SequenceFlow': 'sequence',
  'bpmn:MessageFlow': 'message',
  'bpmn:Association': 'association',
};

// Declarations referenced by DataObjectReference/DataStoreReference; they carry
// no shape of their own.
const IGNORED_TYPES: Record<string, true> = {
  'bpmn:DataObject': true,
  'bpmn:DataStore': true,
};

/** Names of DataObject/DataStore declarations, used to name their references. */
export function collectDeclarations(ctx: ImportContext, rootElements: ModdleElement[]) {
  for (const element of rootElements) {
    if (element.$type === 'bpmn:DataObject' && element.id) {
      ctx.dataObjectNames.set(element.id, text(element, 'name') ?? element.id);
    }
    if (element.$type === 'bpmn:DataStore' && element.id) {
      ctx.dataStoreNames.set(element.id, text(element, 'name') ?? element.id);
    }
  }
}

// The `description` of an element, and its `ext` (which holds a documentation that is no plain text).
function slotsOf(
  ctx: ImportContext,
  raw: ModdleElement,
  extra?: Record<string, ModdleElement | undefined>,
): { description?: string; ext?: Ext } {
  const { description, keep } = documentationOf(raw);
  const ext = ctx.residual.of(raw, extra, keep);
  return { ...(description === undefined ? {} : { description }), ...(ext ? { ext } : {}) };
}

// An activity or a gateway that can name one of its outgoing flows as the default.
const hasDefaultFlow = (type: string): boolean =>
  type === 'bpmn:ExclusiveGateway' ||
  type === 'bpmn:InclusiveGateway' ||
  type === 'bpmn:ComplexGateway' ||
  type === 'bpmn:EventBasedGateway' ||
  type === 'bpmn:CallActivity' ||
  type.endsWith('Task') ||
  isSubprocessType(type);

function parseArtifact(ctx: ImportContext, raw: ModdleElement) {
  const id = raw.id;
  if (!id) {
    ctx.fail(`${raw.$type} has no id`);
    return;
  }
  if (raw.$type === 'bpmn:TextAnnotation') {
    const body = text(raw, 'text') ?? '';
    ctx.addElement({
      id,
      type: 'bpmn:TextAnnotation',
      name: firstLine(body, id),
      text: body,
      ...slotsOf(ctx, raw),
    });
    return;
  }
  if (raw.$type === 'bpmn:DataStoreReference') {
    const dataStoreId = refId(raw, 'dataStoreRef');
    ctx.addElement({
      id,
      type: 'bpmn:DataStoreReference',
      name:
        text(raw, 'name') ??
        (dataStoreId ? ctx.dataStoreNames.get(dataStoreId) : undefined) ??
        id,
      ...slotsOf(ctx, raw, { dataStoreRef: ref(raw, 'dataStoreRef') }),
    });
    return;
  }
  if (raw.$type === 'bpmn:DataObjectReference') {
    const dataObjectId = refId(raw, 'dataObjectRef');
    ctx.addElement({
      id,
      type: 'bpmn:DataObjectReference',
      name:
        text(raw, 'name') ??
        (dataObjectId ? ctx.dataObjectNames.get(dataObjectId) : undefined) ??
        id,
      ...slotsOf(ctx, raw, { dataObjectRef: ref(raw, 'dataObjectRef') }),
    });
    return;
  }
  if (raw.$type === 'bpmn:Group') {
    const category = ref(raw, 'categoryValueRef');
    const name = category ? (text(category, 'value') ?? category.id ?? id) : id;
    if (category?.id) ctx.groupByCategory.set(category.id, name);
    ctx.addElement({ id, type: 'bpmn:Group', name, ...slotsOf(ctx, raw) });
    return;
  }
  ctx.skip(raw, 'unsupported artifact', ctx.skippedIds);
}

function parseNode(
  ctx: ImportContext,
  raw: ModdleElement,
  scope: Scope,
  subprocessId: string | undefined,
  inheritedLaneId: string | undefined,
) {
  const type = raw.$type;
  if (IGNORED_TYPES[type]) return;
  if (ARTIFACT_NODES[type]) {
    parseArtifact(ctx, raw);
    const rawRefs = refs(raw, 'categoryValueRef');
    if (rawRefs.length > 0 && raw.id && type !== 'bpmn:Group') {
      ctx.categoryRefs.set(
        raw.id,
        rawRefs.map((entry) => entry.id).filter((id): id is string => !!id),
      );
    }
    return;
  }
  if (!SUPPORTED_NODES[type]) {
    ctx.skip(raw, 'unsupported BPMN element', ctx.skippedIds);
    return;
  }
  const id = raw.id;
  if (!id) {
    ctx.fail(`${type} has no id`);
    return;
  }
  const isSubprocess = isSubprocessType(type);

  const event = parseEventDefinition(ctx, raw);
  if (event.skipped) return;
  const loop = parseLoop(ctx, raw);
  // A send or receive task names its message itself; an event names it through its definition.
  const messageRef = type === 'bpmn:SendTask' || type === 'bpmn:ReceiveTask' ? refId(raw, 'messageRef') : undefined;
  const targetRef = messageRef ?? event.ref;
  const laneId = ctx.laneByNode.get(id) ?? inheritedLaneId;
  const node: RichGraphElement = {
    id,
    type: type as NodeType,
    name: text(raw, 'name') ?? '',
    ...(laneId ? { laneId } : {}),
    ...slotsOf(ctx, raw),
    ...(subprocessId && type !== 'bpmn:BoundaryEvent' ? { subprocessId } : {}),
    ...(event.eventDefinition ? { eventDefinition: event.eventDefinition } : {}),
    ...(targetRef ? { ref: targetRef } : {}),
    ...(type === 'bpmn:ScriptTask'
      ? {
          ...(text(raw, 'script') ? { script: text(raw, 'script') } : {}),
          ...(text(raw, 'scriptFormat') ? { scriptFormat: text(raw, 'scriptFormat') } : {}),
        }
      : {}),
    ...(type === 'bpmn:StartEvent' && raw.isInterrupting === false ? { isInterrupting: false } : {}),
    ...(type === 'bpmn:EventBasedGateway'
      ? {
          ...(raw.instantiate === true ? { instantiate: true } : {}),
          ...(text(raw, 'eventGatewayType') === 'Parallel' ? { eventGatewayType: 'Parallel' as const } : {}),
        }
      : {}),
    ...(event.linkName ? { linkName: event.linkName } : {}),
    ...(event.timer ? { timer: event.timer } : {}),
    ...(event.condition ? { attributes: { condition: event.condition } } : {}),
    ...(loop ? { loop } : {}),
    ...(type === 'bpmn:CallActivity' && text(raw, 'calledElement') ? { calledElement: text(raw, 'calledElement') } : {}),
    ...((type.endsWith('Task') || isSubprocess || type === 'bpmn:CallActivity') && (raw.isForCompensation === true || raw.isForCompensation === 'true')
      ? { isForCompensation: true }
      : {}),
    ...(type === 'bpmn:Transaction'
      ? {
          transaction: {
            ...(text(raw, 'method') ? { method: text(raw, 'method') as '##Compensate' | '##Image' | '##WebService' } : {}),
            ...(text(raw, 'protocol') ? { protocol: text(raw, 'protocol') } : {}),
          },
        }
      : {}),
    ...(type === 'bpmn:SubProcess' && (raw.triggeredByEvent === true || raw.triggeredByEvent === 'true')
      ? { triggeredByEvent: true }
      : {}),
    ...(type === 'bpmn:BoundaryEvent'
      ? {
          ...(refId(raw, 'attachedToRef') ? { attachedTo: refId(raw, 'attachedToRef') } : {}),
          ...(raw.cancelActivity === false ? { cancelActivity: false } : {}),
        }
      : {}),
  };
  ctx.addElement(node);
  const rawRefs = refs(raw, 'categoryValueRef');
  if (rawRefs.length > 0) {
    ctx.categoryRefs.set(
      id,
      rawRefs.map((entry) => entry.id).filter((entry): entry is string => !!entry),
    );
  }
  if (hasDefaultFlow(type)) {
    const defaultFlow = ref(raw, 'default');
    if (defaultFlow?.id) ctx.defaultFlows.add(defaultFlow.id);
  }
  if (isSubprocess) {
    parseScope(ctx, list(raw, 'flowElements'), scope, id, laneId);
    parseArtifacts(ctx, raw, scope, id);
  }
}

export function parseFlow(ctx: ImportContext, raw: ModdleElement, kind: RawFlow['kind']) {
  ctx.rawFlows.push({ element: raw, kind });
}

// parseArtifacts and parseScope stay with parseNode: a subprocess recurses into
// both, so splitting them out would create an import cycle.
export function parseArtifacts(
  ctx: ImportContext,
  container: ModdleElement,
  scope: Scope,
  subprocessId: string | undefined,
) {
  for (const raw of list(container, 'artifacts')) {
    if (raw.$type === 'bpmn:Association') {
      parseFlow(ctx, raw, 'association');
    } else {
      parseNode(ctx, raw, scope, subprocessId, undefined);
    }
  }
}

export function parseScope(
  ctx: ImportContext,
  flowElements: ModdleElement[],
  scope: Scope,
  subprocessId: string | undefined,
  inheritedLaneId: string | undefined,
) {
  for (const raw of flowElements) {
    if (raw.$type === 'bpmn:SequenceFlow' || raw.$type === 'bpmn:Association') {
      parseFlow(ctx, raw, FLOW_TYPES[raw.$type]);
      continue;
    }
    if (raw.$type === 'bpmn:MessageFlow') {
      ctx.fail(`message flow ${raw.id ?? '?'} must live in the collaboration`);
      continue;
    }
    if (raw.$type === 'bpmn:LaneSet') {
      ctx.fail(`unexpected laneSet ${raw.id ?? '?'} inside flowElements`);
      continue;
    }
    parseNode(ctx, raw, scope, subprocessId, inheritedLaneId);
  }
}

/** Group membership is expressed as categoryValueRef on members. */
export function applyGroups(ctx: ImportContext) {
  for (const element of ctx.elements) {
    const ids = ctx.categoryRefs.get(element.id);
    if (!ids || ids.length === 0) continue;
    const groupName = ids.map((id) => ctx.groupByCategory.get(id)).find((name) => !!name);
    if (groupName) element.group = groupName;
    else ctx.warnings.push(`element ${element.id} references a category without a group`);
  }
}
