export type SemanticSeverity = 'error' | 'warning';

export interface SemanticIssue {
  code: string;
  severity: SemanticSeverity;
  message: string;
  elementId?: string;
  flowId?: string;
}

// Structural subset shared by RichGraph and the post-normalize graph. Kept
// independent of Zod so the validator can run on plain fixtures.
export interface SemanticGraph {
  process: { id: string; kind: 'process' | 'collaboration' };
  pools?: { id: string; name: string }[];
  lanes?: { id: string; poolId?: string }[];
  elements: {
    id: string;
    type: string;
    eventDefinition?: string;
    timer?: { type?: string; value?: string };
    loop?: { type?: string };
    attributes?: { condition?: string };
    attachedTo?: string;
    cancelActivity?: boolean;
    subprocessId?: string;
    triggeredByEvent?: boolean;
    isForCompensation?: boolean;
    transaction?: { method?: string; protocol?: string };
    linkName?: string;
    laneId?: string;
  }[];
  flows: { id: string; from: string; to: string; kind?: string }[];
}

const EVENT_TYPES: Record<string, true> = {
  'bpmn:StartEvent': true,
  'bpmn:EndEvent': true,
  'bpmn:IntermediateThrowEvent': true,
  'bpmn:IntermediateCatchEvent': true,
  'bpmn:BoundaryEvent': true,
};

const ARTIFACT_TYPES: Record<string, true> = {
  'bpmn:TextAnnotation': true,
  'bpmn:DataStoreReference': true,
  'bpmn:DataObjectReference': true,
  'bpmn:Group': true,
};

const ALLOWED_DEFINITIONS: Record<string, Record<string, true>> = {
  'bpmn:StartEvent': {
    message: true,
    timer: true,
    signal: true,
    conditional: true,
  },
  'bpmn:EndEvent': {
    message: true,
    signal: true,
    error: true,
    escalation: true,
    terminate: true,
    compensate: true,
  },
  'bpmn:IntermediateThrowEvent': {
    message: true,
    signal: true,
    escalation: true,
    link: true,
    compensate: true,
  },
  'bpmn:IntermediateCatchEvent': {
    message: true,
    timer: true,
    signal: true,
    conditional: true,
    link: true,
  },
  'bpmn:BoundaryEvent': {
    message: true,
    timer: true,
    signal: true,
    error: true,
    escalation: true,
    conditional: true,
    compensate: true,
  },
};

const EVENT_SUBPROCESS_START_DEFINITIONS: Record<string, true> = {
  message: true,
  timer: true,
  signal: true,
  error: true,
  escalation: true,
  conditional: true,
  compensate: true,
};

const GATEWAY_TYPES: Record<string, true> = {
  'bpmn:ExclusiveGateway': true,
  'bpmn:ParallelGateway': true,
  'bpmn:InclusiveGateway': true,
  'bpmn:ComplexGateway': true,
  'bpmn:EventBasedGateway': true,
};

function isActivity(type: string): boolean {
  return type === 'bpmn:SubProcess' || type === 'bpmn:Transaction' || type === 'bpmn:CallActivity' || type.endsWith('Task');
}

function issue(
  code: string,
  severity: SemanticSeverity,
  message: string,
  ids: { elementId?: string; flowId?: string } = {},
): SemanticIssue {
  return { code, severity, message, ...ids };
}

export function validateGraphSemantics(graph: SemanticGraph): SemanticIssue[] {
  const issues: SemanticIssue[] = [];
  const elements = graph.elements;
  const flows = graph.flows;
  const pools = graph.pools ?? [];
  const lanes = graph.lanes ?? [];
  const elementIds = new Set(elements.map((element) => element.id));
  const poolIds = new Set(pools.map((pool) => pool.id));
  const elementById = new Map(elements.map((element) => [element.id, element]));

  // 1. One namespace for process, pools, lanes, elements and flows.
  const seen = new Map<string, string>();
  const claim = (id: string, label: string) => {
    const previous = seen.get(id);
    if (previous !== undefined) {
      issues.push(
        issue(
          'duplicate-id',
          'error',
          `id ${id} is used by both ${previous} and ${label}`,
        ),
      );
      return;
    }
    seen.set(id, label);
  };
  claim(graph.process.id, 'process');
  for (const pool of pools) claim(pool.id, `pool ${pool.id}`);
  for (const lane of lanes) claim(lane.id, `lane ${lane.id}`);
  for (const element of elements) claim(element.id, `${element.type} ${element.id}`);
  for (const flow of flows) claim(flow.id, `flow ${flow.id}`);

  // 2. Endpoints that cannot resolve. Normalize repairs most of these; running
  // this validator after normalize still catches graphs assembled by import or
  // by hand, and the pre-normalize selfcheck exercises the rules directly.
  for (const flow of flows) {
    const fromParticipant = poolIds.has(flow.from);
    const toParticipant = poolIds.has(flow.to);
    if (!elementIds.has(flow.from) && !fromParticipant) {
      issues.push(
        issue('dangling-ref', 'error', `flow ${flow.id} source ${flow.from} is not an element`, {
          flowId: flow.id,
        }),
      );
    }
    if (!elementIds.has(flow.to) && !toParticipant) {
      issues.push(
        issue('dangling-ref', 'error', `flow ${flow.id} target ${flow.to} is not an element`, {
          flowId: flow.id,
        }),
      );
    }
    if ((fromParticipant || toParticipant) && (flow.kind ?? 'sequence') !== 'message') {
      issues.push(
        issue(
          'participant-flow-kind',
          'error',
          `flow ${flow.id} connects a participant but is not a message flow`,
          { flowId: flow.id },
        ),
      );
    }
    if ((fromParticipant || toParticipant) && pools.length < 2) {
      issues.push(
        issue(
          'participant-flow-single-pool',
          'error',
          `flow ${flow.id} connects a participant in a single-pool diagram; not supported`,
          { flowId: flow.id },
        ),
      );
    }
  }
  for (const element of elements) {
    if (element.attachedTo !== undefined && !elementIds.has(element.attachedTo)) {
      issues.push(
        issue(
          'dangling-ref',
          'error',
          `${element.id} is attached to missing element ${element.attachedTo}`,
          { elementId: element.id },
        ),
      );
    }
    if (element.subprocessId !== undefined && !elementIds.has(element.subprocessId)) {
      issues.push(
        issue(
          'dangling-ref',
          'error',
          `${element.id} has missing subprocess ${element.subprocessId}`,
          { elementId: element.id },
        ),
      );
    }
  }

  // 3. Start/end coverage. A pool with only artifacts is empty by this rule;
  // otherwise each non-empty process or pool needs one start. Multiple starts
  // are legal BPMN, so they stay a warning.
  // Only process-level nodes count: a subprocess has its own start/end scope.
  const controlElements = elements.filter(
    (element) => !ARTIFACT_TYPES[element.type] && element.subprocessId === undefined,
  );
  const startCount = (list: typeof elements) =>
    list.filter((element) => element.type === 'bpmn:StartEvent').length;
  const endCount = (list: typeof elements) =>
    list.filter((element) => element.type === 'bpmn:EndEvent').length;

  const checkCoverage = (list: typeof elements, scope: string) => {
    if (list.length === 0) return;
    if (startCount(list) === 0) {
      // BPMN permits a process with no Start Event; its no-incoming-flow nodes
      // act as implicit starts. Warn instead of blocking a valid imported model.
      issues.push(issue('no-start', 'warning', `${scope} has no start event`));
    } else if (startCount(list) > 1) {
      issues.push(
        issue('multiple-start', 'warning', `${scope} has ${startCount(list)} start events`),
      );
    }
    if (endCount(list) === 0) {
      issues.push(issue('no-end', 'warning', `${scope} has no end event`));
    }
  };

  const lanePool = new Map<string, string>();
  for (const lane of lanes) {
    if (lane.poolId !== undefined) lanePool.set(lane.id, lane.poolId);
  }
  const usePools = pools.length > 0 && lanePool.size > 0;

  if (usePools) {
    for (const pool of pools) {
      const poolElements = controlElements.filter((element) => {
        if (element.laneId === undefined) return false;
        return lanePool.get(element.laneId) === pool.id;
      });
      checkCoverage(poolElements, `pool ${pool.name || pool.id}`);
    }
  } else {
    checkCoverage(controlElements, `process ${graph.process.id}`);
  }

  // 3b. Event subprocesses: only a subprocess, one start event, no sequence flows.
  for (const element of elements) {
    if (element.triggeredByEvent === undefined || element.triggeredByEvent === false) continue;
    if (element.type !== 'bpmn:SubProcess') {
      issues.push(
        issue(
          'invalid-event-subprocess',
          'error',
          `${element.id} is ${element.type}; only bpmn:SubProcess can be an event subprocess`,
          { elementId: element.id },
        ),
      );
      continue;
    }
    const children = elements.filter((child) => child.subprocessId === element.id);
    const starts = children.filter((child) => child.type === 'bpmn:StartEvent');
    if (starts.length !== 1) {
      issues.push(
        issue(
          'event-subprocess-start',
          'error',
          `${element.id} event subprocess needs exactly one start event, found ${starts.length}`,
          { elementId: element.id },
        ),
      );
    } else if (starts[0].eventDefinition === undefined) {
      issues.push(
        issue(
          'event-subprocess-start',
          'error',
          `${element.id} event subprocess start needs a trigger definition`,
          { elementId: starts[0].id },
        ),
      );
    }
    for (const flow of flows) {
      if (flow.from !== element.id && flow.to !== element.id) continue;
      issues.push(
        issue(
          'event-subprocess-flow',
          'error',
          `${element.id} event subprocess cannot take sequence flow ${flow.id}`,
          { flowId: flow.id, elementId: element.id },
        ),
      );
    }
  }

  // 4. Event definition matrix. A definition on a non-event is always invalid;
  // a valid definition on the wrong event kind is just as broken.
  for (const element of elements) {
    if (element.eventDefinition === undefined) continue;
    if (!EVENT_TYPES[element.type]) {
      issues.push(
        issue(
          'invalid-event-def',
          'error',
          `${element.id} is ${element.type} and cannot carry an event definition`,
          { elementId: element.id },
        ),
      );
      continue;
    }
    const parent =
      element.subprocessId === undefined ? undefined : elementById.get(element.subprocessId);
    const eventSubprocessStart =
      element.type === 'bpmn:StartEvent' && parent?.triggeredByEvent === true;
    const allowed = eventSubprocessStart
      ? EVENT_SUBPROCESS_START_DEFINITIONS
      : ALLOWED_DEFINITIONS[element.type];
    if (!allowed[element.eventDefinition]) {
      issues.push(
        issue(
          'invalid-event-def',
          'error',
          `${element.id} cannot be a ${element.eventDefinition} ${element.type.replace('bpmn:', '')}`,
          { elementId: element.id },
        ),
      );
    }
    if (element.eventDefinition === 'timer' && !element.timer?.value?.trim()) {
      issues.push(
        issue('timer-no-detail', 'warning', `${element.id} timer has no duration/date/cycle`, {
          elementId: element.id,
        }),
      );
    }
    if (
      element.eventDefinition === 'conditional' &&
      !element.attributes?.condition?.trim()
    ) {
      issues.push(
        issue(
          'conditional-no-condition',
          'warning',
          `${element.id} conditional event has no condition`,
          { elementId: element.id },
        ),
      );
    }
    if (element.eventDefinition !== 'timer' && element.timer !== undefined) {
      issues.push(
        issue(
          'timer-without-definition',
          'error',
          `${element.id} has timer details but is not a timer event`,
          { elementId: element.id },
        ),
      );
    }
  }

  // Compensation activities are activities, not events or gateways.
  for (const element of elements) {
    if (!element.isForCompensation) continue;
    if (!isActivity(element.type)) {
      issues.push(
        issue(
          'compensation-not-activity',
          'error',
          `${element.id} is ${element.type}; only an activity can be a compensation handler`,
          { elementId: element.id },
        ),
      );
    }
  }

  // Loop/multi-instance markers belong on tasks and subprocesses.
  for (const element of elements) {
    if (element.loop === undefined) continue;
    if (element.type !== 'bpmn:SubProcess' && element.type !== 'bpmn:Transaction' && element.type !== 'bpmn:CallActivity' && !element.type.endsWith('Task')) {
      issues.push(
        issue('invalid-loop', 'error', `${element.id} cannot carry a loop marker`, {
          elementId: element.id,
        }),
      );
    }
  }

  // 5. Boundary events attach to an activity and name a trigger.
  for (const element of elements) {
    if (element.type !== 'bpmn:BoundaryEvent') continue;
    if (element.attachedTo === undefined) {
      issues.push(
        issue('boundary-bad-host', 'error', `${element.id} has no attachedTo host`, {
          elementId: element.id,
        }),
      );
    } else {
      const host = elementById.get(element.attachedTo);
      if (host && !isActivity(host.type)) {
        issues.push(
          issue(
            'boundary-bad-host',
            'error',
            `${element.id} is attached to ${host.type} ${host.id}, not a task or subprocess`,
            { elementId: element.id },
          ),
        );
      }
    }
    if (element.eventDefinition === undefined) {
      issues.push(
        issue('boundary-no-trigger', 'warning', `${element.id} has no boundary trigger`, {
          elementId: element.id,
        }),
      );
    }
    if (element.eventDefinition === 'error' && element.cancelActivity === false) {
      issues.push(
        issue(
          'boundary-error-cancel',
          'error',
          `${element.id} error boundary must interrupt its host`,
          { elementId: element.id },
        ),
      );
    }
  }

  // 6. Link throw/catch pairs are named and unique. The layout stage relies on
  // exactly one of each; an unpaired link is an error, not a cosmetic warning.
  const linkNames = new Map<string, { throws: number; catches: number }>();
  for (const element of elements) {
    if (element.eventDefinition !== 'link') continue;
    if (element.linkName === undefined || element.linkName.trim() === '') {
      issues.push(
        issue('link-unpaired', 'error', `${element.id} is a link event without linkName`, {
          elementId: element.id,
        }),
      );
      continue;
    }
    const entry = linkNames.get(element.linkName) ?? { throws: 0, catches: 0 };
    if (element.type === 'bpmn:IntermediateThrowEvent') entry.throws += 1;
    else if (element.type === 'bpmn:IntermediateCatchEvent') entry.catches += 1;
    linkNames.set(element.linkName, entry);
  }
  const linkLanePool = new Map(
    lanes.filter((lane) => lane.poolId !== undefined).map((lane) => [lane.id, lane.poolId] as const),
  );
  const poolOfElement = (element: (typeof elements)[number]): string | undefined =>
    element.laneId === undefined ? undefined : linkLanePool.get(element.laneId);
  for (const [name, entry] of linkNames) {
    if (entry.throws !== 1 || entry.catches !== 1) {
      issues.push(
        issue(
          'link-unpaired',
          'error',
          `link ${name} needs exactly one throw and one catch, found ${entry.throws} throw / ${entry.catches} catch`,
        ),
      );
      continue;
    }
    const members = elements.filter(
      (element) => element.eventDefinition === 'link' && element.linkName === name,
    );
    const throwEvent = members.find((element) => element.type === 'bpmn:IntermediateThrowEvent');
    const catchEvent = members.find((element) => element.type === 'bpmn:IntermediateCatchEvent');
    const throwPool = throwEvent ? poolOfElement(throwEvent) : undefined;
    const catchPool = catchEvent ? poolOfElement(catchEvent) : undefined;
    if (throwPool !== undefined && catchPool !== undefined && throwPool !== catchPool) {
      issues.push(
        issue(
          'link-cross-pool',
          'warning',
          `link ${name} pairs events in different pools (${throwPool} -> ${catchPool})`,
          { elementId: throwEvent?.id },
        ),
      );
    }
  }

  // 7. Gateways need both directions; a one-out exclusive/event-based gateway
  // has no decision to make and usually means a branch was dropped.
  for (const element of elements) {
    if (!GATEWAY_TYPES[element.type]) continue;
    const incoming = flows.filter(
      (flow) => flow.to === element.id && flow.kind !== 'association',
    ).length;
    const outgoing = flows.filter(
      (flow) => flow.from === element.id && flow.kind !== 'association',
    ).length;
    if (incoming === 0) {
      issues.push(
        issue('gateway-no-in', 'error', `${element.id} gateway has no incoming flow`, {
          elementId: element.id,
        }),
      );
    }
    if (outgoing === 0) {
      issues.push(
        issue('gateway-no-out', 'error', `${element.id} gateway has no outgoing flow`, {
          elementId: element.id,
        }),
      );
    } else if (
      outgoing === 1 &&
      (element.type === 'bpmn:ExclusiveGateway' ||
        element.type === 'bpmn:EventBasedGateway')
    ) {
      issues.push(
        issue('degenerate-gateway', 'warning', `${element.id} gateway has one outgoing flow`, {
          elementId: element.id,
        }),
      );
    }
  }

  return issues;
}
