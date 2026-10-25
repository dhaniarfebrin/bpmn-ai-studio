import { BpmnModdle, type ModdleElement } from 'bpmn-moddle';
import { RichGraph } from './richGraphSchema';
import type {
  RichGraph as RichGraphType,
  RichGraphElement,
  RichGraphFlow,
  RichGraphLane,
  RichGraphPool,
} from './richGraphSchema';
import type { NodeType } from './graphSchema';

export class BpmnImportError extends Error {
  issues: string[];

  constructor(issues: string[]) {
    super(
      `Cannot import BPMN: ${issues[0]}${issues.length > 1 ? ` (+${issues.length - 1} more)` : ''}`,
    );
    this.name = 'BpmnImportError';
    this.issues = issues;
  }
}

export interface BpmnImportResult {
  graph: RichGraphType;
  warnings: string[];
  /** Elements and flows dropped because BPMN does not support them yet. */
  skipped: string[];
}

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

type Scope = {
  process: ModdleElement;
  pool: RichGraphPool | undefined;
  poolId: string | undefined;
  firstLaneId: string | undefined;
};

type RawFlow = {
  element: ModdleElement;
  kind: 'sequence' | 'message' | 'association';
};

function list(element: ModdleElement, key: string): ModdleElement[] {
  const value = element[key];
  return Array.isArray(value) ? (value as ModdleElement[]) : [];
}

function ref(element: ModdleElement, key: string): ModdleElement | undefined {
  const value = element[key];
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as ModdleElement)
    : undefined;
}

function refs(element: ModdleElement, key: string): ModdleElement[] {
  const value = element[key];
  if (Array.isArray(value)) return value as ModdleElement[];
  return value && typeof value === 'object' ? [value as ModdleElement] : [];
}

function text(element: ModdleElement, key: string): string | undefined {
  const value = element[key];
  return typeof value === 'string' ? value : undefined;
}

function refId(element: ModdleElement, key: string): string | undefined {
  return ref(element, key)?.id;
}

function bodyText(element: ModdleElement | undefined): string | undefined {
  const body = element?.body;
  return typeof body === 'string' ? body : undefined;
}

function firstLine(value: string | undefined, fallback: string): string {
  const line = (value ?? '').split('\n')[0].trim();
  return line || fallback;
}

function basename(fileName: string): string {
  return fileName.replace(/^.*[\\/]/, '');
}

/**
 * Reads the supported semantic subset of a BPMN 2.0 file into RichGraph.
 * DI is intentionally ignored: placement is recomputed by the layout stage.
 * Unsupported elements are reported in `skipped` instead of failing the
 * import; structural conflicts that are not caused by them are still rejected.
 */
export async function importBpmnXml(
  xml: string,
  fileName = 'diagram.bpmn',
): Promise<BpmnImportResult> {
  const issues: string[] = [];
  const warnings: string[] = [];
  const skipped: string[] = [];
  const fail = (message: string) => issues.push(message);
  // Ids of unsupported elements and of the flows touching them, so that a
  // skip never escalates into a "missing element" failure.
  const skippedIds = new Set<string>();
  const skippedFlowIds = new Set<string>();
  const skip = (raw: ModdleElement, reason: string, ids: Set<string>) => {
    skipped.push(`${raw.$type} ${raw.id ?? '?'} skipped: ${reason}`);
    if (raw.id) ids.add(raw.id);
  };

  let root: ModdleElement;
  try {
    const moddle = new BpmnModdle();
    const parsed = await moddle.fromXML(xml);
    root = parsed.rootElement;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new BpmnImportError([`not valid BPMN XML: ${message}`]);
  }

  const rootElements = list(root, 'rootElements');
  const processes = rootElements.filter((element) => element.$type === 'bpmn:Process');
  const collaborations = rootElements.filter((element) => element.$type === 'bpmn:Collaboration');

  if (processes.length === 0) {
    throw new BpmnImportError(['no bpmn:process found']);
  }
  if (collaborations.length > 1) {
    fail(`multiple collaborations are not supported (${collaborations.length})`);
  }

  const collaboration = collaborations[0];
  const participants = collaboration ? list(collaboration, 'participants') : [];
  const processById = new Map(processes.map((process) => [process.id, process] as const));

  if (participants.length === 0 && processes.length > 1) {
    fail(`multiple processes require a collaboration with participants (${processes.length})`);
  }
  if (participants.length > 0 && !collaboration) {
    fail('participants found without a collaboration');
  }

  const pools: RichGraphPool[] = [];
  const scopes: Scope[] = [];
  const usedProcessIds = new Set<string>();

  if (participants.length > 0) {
    for (const participant of participants) {
      const processId = refId(participant, 'processRef');
      if (!processId) {
        fail(`participant ${participant.id ?? '?'} has no processRef`);
        continue;
      }
      const process = processById.get(processId);
      if (!process) {
        fail(`participant ${participant.id ?? '?'} references missing process ${processId}`);
        continue;
      }
      if (usedProcessIds.has(processId)) {
        fail(`process ${processId} is referenced by more than one participant`);
        continue;
      }
      usedProcessIds.add(processId);
      const pool: RichGraphPool = {
        id: participant.id ?? `Pool_${processId}`,
        name: text(participant, 'name') ?? text(process, 'name') ?? processId,
      };
      pools.push(pool);
      scopes.push({ process, pool, poolId: pool.id, firstLaneId: undefined });
    }
    for (const process of processes) {
      if (process.id && !usedProcessIds.has(process.id)) {
        fail(`process ${process.id} is not referenced by a participant`);
      }
    }
  } else {
    const process = processes[0];
    scopes.push({ process, pool: undefined, poolId: undefined, firstLaneId: undefined });
  }

  if (scopes.length === 0) {
    throw new BpmnImportError(issues.length > 0 ? issues : ['no process could be resolved']);
  }

  const elements: RichGraphElement[] = [];
  const flows: RichGraphFlow[] = [];
  const lanes: RichGraphLane[] = [];
  const rawFlows: RawFlow[] = [];
  const elementById = new Map<string, RichGraphElement>();
  const laneByNode = new Map<string, string>();
  const usedLaneIds = new Set<string>();
  const categoryRefs = new Map<string, string[]>();
  const groupByCategory = new Map<string, string>();
  const defaultFlows = new Set<string>();

  const dataObjectNames = new Map<string, string>();
  const dataStoreNames = new Map<string, string>();
  for (const element of rootElements) {
    if (element.$type === 'bpmn:DataObject' && element.id) {
      dataObjectNames.set(element.id, text(element, 'name') ?? element.id);
    }
    if (element.$type === 'bpmn:DataStore' && element.id) {
      dataStoreNames.set(element.id, text(element, 'name') ?? element.id);
    }
  }

  const addElement = (element: RichGraphElement) => {
    if (elementById.has(element.id)) {
      fail(`duplicate element id ${element.id}`);
      return;
    }
    elementById.set(element.id, element);
    elements.push(element);
  };

  const parseArtifact = (raw: ModdleElement) => {
    const id = raw.id;
    if (!id) {
      fail(`${raw.$type} has no id`);
      return;
    }
    if (raw.$type === 'bpmn:TextAnnotation') {
      const body = text(raw, 'text') ?? '';
      addElement({
        id,
        type: 'bpmn:TextAnnotation',
        name: firstLine(body, id),
        text: body,
      });
      return;
    }
    if (raw.$type === 'bpmn:DataStoreReference') {
      const dataStoreId = refId(raw, 'dataStoreRef');
      addElement({
        id,
        type: 'bpmn:DataStoreReference',
        name:
          text(raw, 'name') ??
          (dataStoreId ? dataStoreNames.get(dataStoreId) : undefined) ??
          id,
      });
      return;
    }
    if (raw.$type === 'bpmn:DataObjectReference') {
      const dataObjectId = refId(raw, 'dataObjectRef');
      addElement({
        id,
        type: 'bpmn:DataObjectReference',
        name:
          text(raw, 'name') ??
          (dataObjectId ? dataObjectNames.get(dataObjectId) : undefined) ??
          id,
      });
      return;
    }
    if (raw.$type === 'bpmn:Group') {
      const category = ref(raw, 'categoryValueRef');
      const name = category ? (text(category, 'value') ?? category.id ?? id) : id;
      if (category?.id) groupByCategory.set(category.id, name);
      addElement({ id, type: 'bpmn:Group', name });
      return;
    }
    skip(raw, 'unsupported artifact', skippedIds);
  };

  const parseEventDefinition = (
    raw: ModdleElement,
  ): {
    skipped?: true;
    eventDefinition?: RichGraphElement['eventDefinition'];
    linkName?: string;
    timer?: RichGraphElement['timer'];
    condition?: string;
  } => {
    const definitions = list(raw, 'eventDefinitions');
    if (definitions.length > 1) {
      fail(`${raw.id ?? '?'} has ${definitions.length} event definitions; only one is supported`);
      return {};
    }
    const definition = definitions[0];
    if (!definition) return {};
    switch (definition.$type) {
      case 'bpmn:MessageEventDefinition':
        return { eventDefinition: 'message' };
      case 'bpmn:TimerEventDefinition': {
        const duration = bodyText(ref(definition, 'timeDuration'));
        const date = bodyText(ref(definition, 'timeDate'));
        const cycle = bodyText(ref(definition, 'timeCycle'));
        if (duration) return { eventDefinition: 'timer', timer: { type: 'duration', value: duration } };
        if (date) return { eventDefinition: 'timer', timer: { type: 'date', value: date } };
        if (cycle) return { eventDefinition: 'timer', timer: { type: 'cycle', value: cycle } };
        return { eventDefinition: 'timer' };
      }
      case 'bpmn:LinkEventDefinition':
        return { eventDefinition: 'link', linkName: text(definition, 'name') };
      case 'bpmn:SignalEventDefinition':
        return { eventDefinition: 'signal' };
      case 'bpmn:ErrorEventDefinition':
        return { eventDefinition: 'error' };
      case 'bpmn:EscalationEventDefinition':
        return { eventDefinition: 'escalation' };
      case 'bpmn:TerminateEventDefinition':
        return { eventDefinition: 'terminate' };
      case 'bpmn:CompensateEventDefinition':
        return { eventDefinition: 'compensate' };
      case 'bpmn:ConditionalEventDefinition':
        return {
          eventDefinition: 'conditional',
          condition: bodyText(ref(definition, 'condition')),
        };
      default:
        skip(
          raw,
          `unsupported event definition ${definition.$type.replace('bpmn:', '')}`,
          skippedIds,
        );
        return { skipped: true };
    }
  };

  const parseLoop = (raw: ModdleElement): RichGraphElement['loop'] => {
    const loop = ref(raw, 'loopCharacteristics');
    if (!loop) return undefined;
    if (loop.$type === 'bpmn:StandardLoopCharacteristics') {
      const maximum = loop.loopMaximum;
      return {
        type: 'standard',
        ...(bodyText(ref(loop, 'loopCondition'))
          ? { condition: bodyText(ref(loop, 'loopCondition')) }
          : {}),
        ...(typeof loop.testBefore === 'boolean' ? { testBefore: loop.testBefore } : {}),
        ...(typeof maximum === 'number' ? { maximum } : {}),
      };
    }
    if (loop.$type === 'bpmn:MultiInstanceLoopCharacteristics') {
      return {
        type: loop.isSequential === true || loop.isSequential === 'true' ? 'sequential' : 'parallel',
        ...(bodyText(ref(loop, 'loopCardinality'))
          ? { cardinality: bodyText(ref(loop, 'loopCardinality')) }
          : {}),
        ...(bodyText(ref(loop, 'completionCondition'))
          ? { completionCondition: bodyText(ref(loop, 'completionCondition')) }
          : {}),
      };
    }
    fail(`${raw.id ?? '?'} uses unsupported loop characteristics`);
    return undefined;
  };

  const parseNode = (
    raw: ModdleElement,
    scope: Scope,
    subprocessId: string | undefined,
    inheritedLaneId: string | undefined,
  ) => {
    const type = raw.$type;
    if (IGNORED_TYPES[type]) return;
    if (ARTIFACT_NODES[type]) {
      parseArtifact(raw);
      const rawRefs = refs(raw, 'categoryValueRef');
      if (rawRefs.length > 0 && raw.id && type !== 'bpmn:Group') {
        categoryRefs.set(
          raw.id,
          rawRefs.map((entry) => entry.id).filter((id): id is string => !!id),
        );
      }
      return;
    }
    if (!SUPPORTED_NODES[type]) {
      skip(raw, 'unsupported BPMN element', skippedIds);
      return;
    }
    const id = raw.id;
    if (!id) {
      fail(`${type} has no id`);
      return;
    }
    const isSubprocess = type === 'bpmn:SubProcess' || type === 'bpmn:Transaction';

    const event = parseEventDefinition(raw);
    if (event.skipped) return;
    const loop = parseLoop(raw);
    const laneId = laneByNode.get(id) ?? inheritedLaneId;
    const node: RichGraphElement = {
      id,
      type: type as NodeType,
      name: text(raw, 'name') ?? '',
      ...(laneId ? { laneId } : {}),
      ...(subprocessId && type !== 'bpmn:BoundaryEvent' ? { subprocessId } : {}),
      ...(event.eventDefinition ? { eventDefinition: event.eventDefinition } : {}),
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
    addElement(node);
    const rawRefs = refs(raw, 'categoryValueRef');
    if (rawRefs.length > 0) {
      categoryRefs.set(
        id,
        rawRefs.map((entry) => entry.id).filter((entry): entry is string => !!entry),
      );
    }
    if (
      type === 'bpmn:ExclusiveGateway' ||
      type === 'bpmn:InclusiveGateway' ||
      type === 'bpmn:ComplexGateway' ||
      type === 'bpmn:EventBasedGateway'
    ) {
      const defaultFlow = ref(raw, 'default');
      if (defaultFlow?.id) defaultFlows.add(defaultFlow.id);
    }
    if (isSubprocess) {
      parseScope(list(raw, 'flowElements'), scope, id, laneId);
      parseArtifacts(raw, scope, id);
    }
  };

  const parseFlow = (raw: ModdleElement, kind: RawFlow['kind']) => {
    rawFlows.push({ element: raw, kind });
  };

  function parseArtifacts(container: ModdleElement, scope: Scope, subprocessId: string | undefined) {
    for (const raw of list(container, 'artifacts')) {
      if (raw.$type === 'bpmn:Association') {
        parseFlow(raw, 'association');
      } else {
        parseNode(raw, scope, subprocessId, undefined);
      }
    }
  }

  function parseScope(
    flowElements: ModdleElement[],
    scope: Scope,
    subprocessId: string | undefined,
    inheritedLaneId: string | undefined,
  ) {
    for (const raw of flowElements) {
      if (raw.$type === 'bpmn:SequenceFlow' || raw.$type === 'bpmn:Association') {
        parseFlow(raw, FLOW_TYPES[raw.$type]);
        continue;
      }
      if (raw.$type === 'bpmn:MessageFlow') {
        fail(`message flow ${raw.id ?? '?'} must live in the collaboration`);
        continue;
      }
      if (raw.$type === 'bpmn:LaneSet') {
        fail(`unexpected laneSet ${raw.id ?? '?'} inside flowElements`);
        continue;
      }
      parseNode(raw, scope, subprocessId, inheritedLaneId);
    }
  }

  // Lanes per process; a pool without lanes gets one synthetic lane so its
  // elements keep their process membership through the multi-pool renderer.
  for (const scope of scopes) {
    const process = scope.process;
    const processLanes: RichGraphLane[] = [];
    const parseLane = (lane: ModdleElement, parentLaneId: string | undefined, siblingOrder: number) => {
      const id = lane.id;
      if (!id) {
        fail('lane has no id');
        return;
      }
      if (usedLaneIds.has(id)) {
        fail(`duplicate lane id ${id}`);
        return;
      }
      usedLaneIds.add(id);
      const graphLane: RichGraphLane = {
        id,
        name: text(lane, 'name') ?? id,
        order: siblingOrder,
        ...(scope.poolId ? { poolId: scope.poolId } : {}),
        ...(parentLaneId ? { parentLaneId } : {}),
      };
      processLanes.push(graphLane);
      lanes.push(graphLane);
      for (const node of refs(lane, 'flowNodeRef')) {
        const nodeId = node.id;
        if (!nodeId) continue;
        const previous = laneByNode.get(nodeId);
        if (previous && previous !== id) {
          fail(`element ${nodeId} belongs to multiple lanes`);
          continue;
        }
        laneByNode.set(nodeId, id);
      }
      const childSet = ref(lane, 'childLaneSet');
      if (!childSet) return;
      list(childSet, 'lanes').forEach((child, index) => parseLane(child, id, index));
    };
    for (const laneSet of list(process, 'laneSets')) {
      list(laneSet, 'lanes').forEach((lane, index) => parseLane(lane, undefined, index));
    }
    if (scope.pool && processLanes.length === 0) {
      const id = `Lane_${scope.pool.id}`;
      if (!usedLaneIds.has(id)) {
        usedLaneIds.add(id);
        const graphLane: RichGraphLane = {
          id,
          name: scope.pool.name,
          order: 0,
          poolId: scope.pool.id,
        };
        processLanes.push(graphLane);
        lanes.push(graphLane);
        warnings.push(`pool ${scope.pool.name} had no lanes; added ${id}`);
      }
    }
    scope.firstLaneId = processLanes[0]?.id;
  }

  for (const scope of scopes) {
    parseScope(list(scope.process, 'flowElements'), scope, undefined, scope.firstLaneId);
    parseArtifacts(scope.process, scope, undefined);
  }

  if (collaboration) {
    parseArtifacts(collaboration, scopes[0], undefined);
    for (const raw of list(collaboration, 'messageFlows')) {
      parseFlow(raw, 'message');
    }
  }

  // Lane membership must resolve, and subprocess children inherit their parent's
  // lane when the file leaves them out.
  for (const nodeId of laneByNode.keys()) {
    if (!elementById.has(nodeId) && !skippedIds.has(nodeId)) {
      fail(`lane references missing element ${nodeId}`);
    }
  }
  for (const element of elements) {
    if (element.type === 'bpmn:BoundaryEvent' && element.attachedTo) {
      const host = elementById.get(element.attachedTo);
      if (host?.laneId) element.laneId = host.laneId;
    }
  }

  // Group membership is expressed as categoryValueRef on members.
  for (const element of elements) {
    const ids = categoryRefs.get(element.id);
    if (!ids || ids.length === 0) continue;
    const groupName = ids.map((id) => groupByCategory.get(id)).find((name) => !!name);
    if (groupName) element.group = groupName;
    else warnings.push(`element ${element.id} references a category without a group`);
  }
  const elementPool = new Map<string, string | undefined>();
  const lanePool = new Map(
    lanes
      .filter((lane) => lane.poolId !== undefined)
      .map((lane) => [lane.id, lane.poolId] as const),
  );
  for (const element of elements) {
    elementPool.set(
      element.id,
      element.laneId === undefined ? undefined : lanePool.get(element.laneId),
    );
  }

  const poolIds = new Set(pools.map((pool) => pool.id));
  for (const raw of rawFlows) {
    const id = raw.element.id;
    if (!id) {
      fail(`${raw.kind} flow has no id`);
      continue;
    }
    const from = refId(raw.element, 'sourceRef');
    const to = refId(raw.element, 'targetRef');
    if (!from || !to) {
      fail(`${raw.kind} flow ${id} has an unresolved endpoint`);
      continue;
    }
    if (skippedIds.has(from) || skippedIds.has(to)) {
      skip(
        raw.element,
        `references skipped element ${skippedIds.has(from) ? from : to}`,
        skippedFlowIds,
      );
      continue;
    }
    const fromIsPool = poolIds.has(from);
    const toIsPool = poolIds.has(to);
    if (fromIsPool || toIsPool) {
      if (raw.kind !== 'message') {
        fail(`${raw.kind} flow ${id} connects a participant; only message flows may do that`);
        continue;
      }
      if (pools.length < 2) {
        fail(`message flow ${id} targets a participant in a single-pool diagram; not supported`);
        continue;
      }
    }
    if ((!fromIsPool && !elementById.has(from)) || (!toIsPool && !elementById.has(to))) {
      fail(`${raw.kind} flow ${id} references a missing element`);
      continue;
    }
    if (raw.kind === 'sequence') {
      const scopeOf = (id: string): string => {
        const element = elementById.get(id);
        if (!element) return '';
        // A boundary event has no subprocessId of its own; it lives in its host's scope.
        const containerId =
          element.type === 'bpmn:BoundaryEvent' && element.attachedTo
            ? elementById.get(element.attachedTo)?.subprocessId
            : element.subprocessId;
        return containerId ?? '';
      };
      const fromScope = scopeOf(from);
      const toScope = scopeOf(to);
      if (fromScope !== toScope) {
        fail(`sequence flow ${id} crosses a subprocess boundary`);
        continue;
      }
      if (fromIsPool || toIsPool) {
        fail(`sequence flow ${id} cannot connect a participant`);
        continue;
      }
      const fromPool = elementPool.get(from);
      const toPool = elementPool.get(to);
      if (fromPool !== undefined && toPool !== undefined && fromPool !== toPool) {
        fail(`sequence flow ${id} crosses pools; use a message flow`);
        continue;
      }
    }
    if (raw.kind === 'message' && !fromIsPool && !toIsPool) {
      const fromPool = elementPool.get(from);
      const toPool = elementPool.get(to);
      if (fromPool !== undefined && toPool !== undefined && fromPool === toPool) {
        fail(`message flow ${id} connects elements in the same pool`);
        continue;
      }
    }
    const condition = ref(raw.element, 'conditionExpression');
    const flow: RichGraphFlow = {
      id,
      from,
      to,
      kind: raw.kind,
      ...(text(raw.element, 'name') ? { label: text(raw.element, 'name') } : {}),
      ...(condition?.body && typeof condition.body === 'string'
        ? { condition: condition.body }
        : {}),
      ...(defaultFlows.has(id) ? { default: true } : {}),
    };
    if (flows.some((existing) => existing.id === id)) {
      fail(`duplicate flow id ${id}`);
      continue;
    }
    flows.push(flow);
  }

  for (const flowId of defaultFlows) {
    if (!flows.some((flow) => flow.id === flowId) && !skippedFlowIds.has(flowId)) {
      fail(`default flow ${flowId} does not exist`);
    }
  }

  if (issues.length > 0) throw new BpmnImportError(issues);

  const primaryProcess = scopes[0].process;
  const poolName = scopes[0].pool?.name;
  const processId = primaryProcess.id ?? 'Process_1';
  const graph: RichGraphType = {
    version: 1,
    description: `Imported ${basename(fileName)}.`,
    meta: {
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      originalPrompt: `Imported BPMN file ${basename(fileName)}`,
      editHistory: [],
    },
    process: {
      id: processId,
      name: text(primaryProcess, 'name') ?? poolName ?? basename(fileName).replace(/\.bpmn$/i, ''),
      kind: pools.length > 0 ? 'collaboration' : 'process',
    },
    ...(pools.length > 0 ? { pools } : {}),
    ...(lanes.length > 0 ? { lanes } : {}),
    elements,
    flows,
  };

  try {
    return { graph: RichGraph.parse(graph), warnings, skipped };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new BpmnImportError([`internal graph validation failed: ${message}`]);
  }
}
