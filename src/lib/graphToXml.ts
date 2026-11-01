import { ARTIFACT_TYPES, isSubprocessType, type NodeType } from './graphSchema';
import { CELL_SIZE, nodeBounds, type Bounds } from './coordSystem';
import { edgeWaypoints } from './diWaypoints';

const PAD = 50;
const POOL_HEADER = 30; // left vertical strip
const SUBPROCESS_PAD = 20; // subprocess bounds padding around its cell plus children
const BOUNDARY_SIZE = 36; // boundary event DI shape, anchored to the host's bottom-right corner
const BOUNDARY_OVERHANG = 18;
const BLACK_BOX_HEIGHT = 80; // a black-box pool is a thin band: its name, nothing inside
const EMPTY_SPAN = { min: 150, max: 750 };
const XMLNS = `xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" targetNamespace="http://bpmn.io/schema/bpmn"`;

// Public input type for the deterministic renderer.
// Flat: nodes carry layout only; flows are a top-level list.
export type RenderGraph = {
  processName: string;
  hasCollaboration: boolean;
  // Id of the process written when the diagram has one (no pool, or a single pool); `Process_1` when absent.
  processId?: string;
  // Documentation of the process written for `processId` (the first process of the diagram).
  processDescription?: string;
  // Root elements the nodes and message flows point to.
  roots?: {
    messages?: { id: string; name: string }[];
    signals?: { id: string; name: string }[];
    errors?: { id: string; name: string; code?: string }[];
    escalations?: { id: string; name: string; code?: string }[];
  };
  // `participantId` / `processId`: what is written for the pool; `Participant_N` / `Process_N` (N = position) when absent.
  pools: {
    id: string;
    name: string;
    description?: string;
    blackBox?: boolean;
    participantId?: string;
    processId?: string;
  }[];
  lanes: { id: string; name: string; description?: string; order: number; poolId?: string; parentLaneId?: string }[];
  nodes: {
    id: string;
    type: NodeType;
    name?: string;
    description?: string;
    laneId?: string;
    center: { x: number; y: number };
    scale: number;
    // Id of the message, signal, error or escalation the event, send/receive task points to.
    ref?: string;
    script?: string;
    scriptFormat?: string;
    isInterrupting?: boolean;
    instantiate?: boolean;
    eventGatewayType?: 'Exclusive' | 'Parallel';
    eventDefinition?:
      | 'message'
      | 'timer'
      | 'signal'
      | 'error'
      | 'escalation'
      | 'conditional'
      | 'link'
      | 'terminate'
      | 'compensate'
      | 'cancel';
    timer?: { type: 'duration' | 'date' | 'cycle'; value: string };
    loop?: {
      type: 'standard' | 'sequential' | 'parallel';
      condition?: string;
      testBefore?: boolean;
      maximum?: number;
      cardinality?: string;
      completionCondition?: string;
    };
    condition?: string;
    linkName?: string;
    text?: string;
    group?: string;
    subprocessId?: string;
    calledElement?: string;
    isForCompensation?: boolean;
    transaction?: { method?: string; protocol?: string };
    triggeredByEvent?: boolean;
    attachedTo?: string;
    cancelActivity?: boolean;
  }[];
  flows: {
    id: string;
    from: string;
    to: string;
    kind: 'sequence' | 'message' | 'association';
    label?: string;
    description?: string;
    ref?: string;
    default?: boolean;
    condition?: string;
  }[];
};

type Edge = {
  id: string;
  sourceId: string;
  targetId: string;
  kind: 'sequence' | 'message' | 'association';
  label?: string;
  description?: string;
  ref?: string;
  condition?: string;
};

function typeToXmlTag(type: string): string {
  // 'bpmn:StartEvent' → 'bpmn:startEvent'
  const colon = type.indexOf(':');
  if (colon < 0) return type.toLowerCase();
  const name = type.slice(colon + 1);
  return `${type.slice(0, colon)}:${name[0].toLowerCase()}${name.slice(1)}`;
}

function esc(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function flowsToEdges(graph: RenderGraph): Edge[] {
  return graph.flows.map(f => ({
    id: f.id,
    sourceId: f.from,
    targetId: f.to,
    kind: f.kind,
    label: f.label,
    description: f.description,
    ref: f.ref,
    condition: f.condition,
  }));
}

function participantXml(id: string, name: string, processRef: string | undefined, description?: string): string {
  const head = `    <bpmn:participant id="${esc(id)}" name="${esc(name)}"${processRef ? ` processRef="${esc(processRef)}"` : ''}`;
  const doc = docChildren(description);
  return doc.length ? `${head}>\n      ${doc[0]}\n    </bpmn:participant>` : `${head} />`;
}

// `<bpmn:documentation>` as the first child of an element, when there is text to write.
function docChildren(description: string | undefined): string[] {
  return description?.trim() ? [`<bpmn:documentation>${esc(description)}</bpmn:documentation>`] : [];
}

const refAttr = (name: string, id: string | undefined) => (id ? ` ${name}="${esc(id)}"` : '');

function r(n: number) { return Math.round(n); }

function processXml(id: string, semantics: string, flows: string, description?: string): string {
  const doc = docChildren(description).map((child) => `    ${child}`);
  return `  <bpmn:process id="${esc(id)}" isExecutable="false">
${[...doc, semantics, flows].filter(Boolean).join('\n')}
  </bpmn:process>`;
}

function buildLaneSetXml(
  id: string,
  sortedLanes: { id: string; name: string; description?: string; parentLaneId?: string }[],
  laneNodeMap: Map<string, string[]>,
): string {
  const renderLane = (
    lane: { id: string; name: string; description?: string; parentLaneId?: string },
    depth: number,
  ): string => {
    const indent = '      '.repeat(depth + 1);
    const refs = [
      ...docChildren(lane.description),
      ...(laneNodeMap.get(lane.id) ?? []).map(nodeId => `<bpmn:flowNodeRef>${esc(nodeId)}</bpmn:flowNodeRef>`),
    ]
      .map(child => `${indent}  ${child}`)
      .join('\n');
    const children = sortedLanes.filter(child => child.parentLaneId === lane.id);
    const childXml = children.length
      ? `\n${indent}  <bpmn:childLaneSet id="LaneSet_${esc(lane.id)}">\n${children
          .map(child => renderLane(child, depth + 1))
          .join('\n')}\n${indent}  </bpmn:childLaneSet>`
      : '';
    return `${indent}<bpmn:lane id="${esc(lane.id)}"${lane.name ? ` name="${esc(lane.name)}"` : ''}>${refs ? `\n${refs}` : ''}${childXml}\n${indent}</bpmn:lane>`;
  };
  const roots = sortedLanes.filter((lane) => lane.parentLaneId === undefined);
  return [
    `    <bpmn:laneSet id="${esc(id)}">`,
    ...roots.map(lane => renderLane(lane, 0)),
    `    </bpmn:laneSet>`,
  ].join('\n');
}

// Participant bounds: content padded by PAD, plus the header strip on the left (and above).
function poolBoundsFor(bs: Bounds[]): Bounds {
  const src = bs.length ? bs : [{ x: 0, y: 0, width: 0, height: 0 }];
  const minX = Math.min(...src.map(b => b.x)) - PAD;
  const minY = Math.min(...src.map(b => b.y)) - PAD;
  const maxX = Math.max(...src.map(b => b.x + b.width)) + PAD;
  const maxY = Math.max(...src.map(b => b.y + b.height)) + PAD;
  return { x: minX - POOL_HEADER, y: minY - POOL_HEADER, width: maxX - minX + POOL_HEADER, height: maxY - minY + POOL_HEADER };
}

function shapeEl(shapeId: string, bpmnEl: string, b: Bounds, attrs = '') {
  return `      <bpmndi:BPMNShape id="${esc(shapeId)}" bpmnElement="${esc(bpmnEl)}"${attrs}>\n        <dc:Bounds x="${r(b.x)}" y="${r(b.y)}" width="${r(b.width)}" height="${r(b.height)}" />\n      </bpmndi:BPMNShape>`;
}

function edgeEl(edge: Edge, sb: Bounds, tb: Bounds, obstacles: Bounds[] = []) {
  const route = edgeWaypoints(sb, tb, obstacles);
  // The label sits on the middle segment of a bent route, and between the centres of a straight one.
  const mid = route.length > 2 ? Math.floor((route.length - 1) / 2) : -1;
  const labelX = mid < 0 ? (sb.x + sb.width / 2 + tb.x + tb.width / 2) / 2 : (route[mid].x + route[mid + 1].x) / 2;
  const labelY = mid < 0 ? (sb.y + sb.height / 2 + tb.y + tb.height / 2) / 2 : (route[mid].y + route[mid + 1].y) / 2;
  const lbl = edge.label
    ? `\n        <bpmndi:BPMNLabel><dc:Bounds x="${r(labelX - 30)}" y="${r(labelY - 10)}" width="60" height="20" /></bpmndi:BPMNLabel>`
    : '';
  const points = route
    .map(p => `\n        <di:waypoint x="${p.x}" y="${p.y}" />`)
    .join('');
  return `      <bpmndi:BPMNEdge id="Edge_${esc(edge.id)}" bpmnElement="${esc(edge.id)}">${points}${lbl}\n      </bpmndi:BPMNEdge>`;
}

// Root-level definitions: one dataStore per reference, one category per group.
function rootExtrasXml(nodes: RenderGraph['nodes'], roots: RenderGraph['roots']): string {
  const out: string[] = [];
  const named = (tag: string, root: { id: string; name: string }, extra = '') =>
    `  <bpmn:${tag} id="${esc(root.id)}"${root.name ? ` name="${esc(root.name)}"` : ''}${extra} />`;
  for (const root of roots?.messages ?? []) out.push(named('message', root));
  for (const root of roots?.signals ?? []) out.push(named('signal', root));
  for (const root of roots?.errors ?? []) out.push(named('error', root, refAttr('errorCode', root.code)));
  for (const root of roots?.escalations ?? []) out.push(named('escalation', root, refAttr('escalationCode', root.code)));
  for (const n of nodes) {
    if (n.type === 'bpmn:DataStoreReference') {
      out.push(`  <bpmn:dataStore id="DataStore_${esc(n.id)}"${n.name ? ` name="${esc(n.name)}"` : ''} />`);
    } else if (n.type === 'bpmn:Group') {
      out.push(`  <bpmn:category id="Category_${esc(n.id)}"><bpmn:categoryValue id="CategoryValue_${esc(n.id)}" value="${esc(n.name ?? n.id)}" /></bpmn:category>`);
    }
  }
  return out.join('\n');
}

// Group name → its categoryValue id. Members point at the category value, never the group.
function groupCategoryValues(nodes: RenderGraph['nodes']): Map<string, string> {
  const out = new Map<string, string>();
  for (const n of nodes) if (n.type === 'bpmn:Group' && n.name) out.set(n.name, `CategoryValue_${n.id}`);
  return out;
}

// categoryValueRef is a FlowElement child: append it whether the element self-closes or not.
function appendChild(el: string, child: string): string {
  const tail = el.trimEnd();
  if (tail.endsWith('/>')) {
    const head = tail.slice(0, -2).trimEnd();
    const tag = /^<([^\s/>]+)/.exec(head.trimStart())?.[1] ?? '';
    return `${head}>\n      ${child}\n    </${tag}>`;
  }
  const close = tail.lastIndexOf('</');
  return `${tail.slice(0, close).trimEnd()}\n      ${child}\n${tail.slice(close)}`;
}

// Children that must come first (incoming/outgoing refs): right after the element's opening tag.
function prependChildren(el: string, children: string[]): string {
  if (!children.length) return el;
  const end = el.indexOf('>');
  const inner = children.map(child => `\n      ${child}`).join('');
  if (el[end - 1] !== '/') return `${el.slice(0, end + 1)}${inner}${el.slice(end + 1)}`;
  const tag = /^\s*<([^\s/>]+)/.exec(el)?.[1] ?? '';
  return `${el.slice(0, end - 1).trimEnd()}>${inner}\n    </${tag}>${el.slice(end + 1)}`;
}

function eventDefinitionXml(n: RenderGraph['nodes'][number]): string {
  if (!n.eventDefinition) return '';
  if (n.eventDefinition === 'link') {
    return `<bpmn:linkEventDefinition id="LinkDef_${esc(n.id)}" name="${esc(n.linkName ?? n.name ?? '')}" />`;
  }
  if (n.eventDefinition === 'timer') {
    if (!n.timer) return `<bpmn:timerEventDefinition id="TimerDef_${esc(n.id)}" />`;
    const tag =
      n.timer.type === 'duration'
        ? 'timeDuration'
        : n.timer.type === 'date'
          ? 'timeDate'
          : 'timeCycle';
    return `<bpmn:timerEventDefinition id="TimerDef_${esc(n.id)}"><bpmn:${tag}>${esc(n.timer.value)}</bpmn:${tag}></bpmn:timerEventDefinition>`;
  }
  if (n.eventDefinition === 'conditional') {
    return `<bpmn:conditionalEventDefinition id="ConditionalDef_${esc(n.id)}"><bpmn:condition xsi:type="bpmn:tFormalExpression">${esc(n.condition ?? '')}</bpmn:condition></bpmn:conditionalEventDefinition>`;
  }
  const refName = { message: 'messageRef', signal: 'signalRef', error: 'errorRef', escalation: 'escalationRef' }[
    n.eventDefinition as string
  ];
  return `<bpmn:${n.eventDefinition}EventDefinition id="${n.eventDefinition}Def_${esc(n.id)}"${refName ? refAttr(refName, n.ref) : ''} />`;
}

function loopXml(loop: NonNullable<RenderGraph['nodes'][number]['loop']>): string {
  if (loop.type === 'standard') {
    const testBefore = loop.testBefore === undefined ? '' : ` testBefore="${loop.testBefore}"`;
    const maximum = loop.maximum === undefined ? '' : ` loopMaximum="${loop.maximum}"`;
    const children = loop.condition
      ? `<bpmn:loopCondition xsi:type="bpmn:tFormalExpression">${esc(loop.condition)}</bpmn:loopCondition>`
      : '';
    return children
      ? `<bpmn:standardLoopCharacteristics${testBefore}${maximum}>${children}</bpmn:standardLoopCharacteristics>`
      : `<bpmn:standardLoopCharacteristics${testBefore}${maximum} />`;
  }
  const children = [
    loop.cardinality ? `<bpmn:loopCardinality xsi:type="bpmn:tFormalExpression">${esc(loop.cardinality)}</bpmn:loopCardinality>` : '',
    loop.completionCondition ? `<bpmn:completionCondition xsi:type="bpmn:tFormalExpression">${esc(loop.completionCondition)}</bpmn:completionCondition>` : '',
  ].filter(Boolean).join('');
  const attrs = ` isSequential="${loop.type === 'sequential'}"`;
  return children
    ? `<bpmn:multiInstanceLoopCharacteristics${attrs}>${children}</bpmn:multiInstanceLoopCharacteristics>`
    : `<bpmn:multiInstanceLoopCharacteristics${attrs} />`;
}

function nodeSemanticXml(n: RenderGraph['nodes'][number], defaultFlowId?: string): string {
  const name = n.name ? ` name="${esc(n.name)}"` : '';
  if (n.type === 'bpmn:DataObjectReference') {
    return `    <bpmn:dataObjectReference id="${esc(n.id)}"${name} dataObjectRef="DataObject_${esc(n.id)}" />\n    <bpmn:dataObject id="DataObject_${esc(n.id)}" />`;
  }
  if (n.type === 'bpmn:BoundaryEvent') {
    const attrs = ` id="${esc(n.id)}"${name}${n.attachedTo ? ` attachedToRef="${esc(n.attachedTo)}"` : ''} cancelActivity="${n.cancelActivity === false ? 'false' : 'true'}"`;
    if (!n.eventDefinition) return `    <bpmn:boundaryEvent${attrs} />`;
    return `    <bpmn:boundaryEvent${attrs}>\n      ${eventDefinitionXml(n)}\n    </bpmn:boundaryEvent>`;
  }
  if (n.type === 'bpmn:TextAnnotation') {
    return `    <bpmn:textAnnotation id="${esc(n.id)}">\n      <bpmn:text>${esc(n.text ?? n.name ?? '')}</bpmn:text>\n    </bpmn:textAnnotation>`;
  }
  if (n.type === 'bpmn:DataStoreReference') {
    return `    <bpmn:dataStoreReference id="${esc(n.id)}"${name} dataStoreRef="DataStore_${esc(n.id)}" />`;
  }
  if (n.type === 'bpmn:Group') {
    return `    <bpmn:group id="${esc(n.id)}" categoryValueRef="CategoryValue_${esc(n.id)}" />`;
  }
  const tag = typeToXmlTag(n.type);
  const called = n.type === 'bpmn:CallActivity' && n.calledElement ? ` calledElement="${esc(n.calledElement)}"` : '';
  const compensation = n.isForCompensation ? ' isForCompensation="true"' : '';
  const message = n.type === 'bpmn:SendTask' || n.type === 'bpmn:ReceiveTask' ? refAttr('messageRef', n.ref) : '';
  const script = n.type === 'bpmn:ScriptTask' ? refAttr('scriptFormat', n.scriptFormat) : '';
  const interrupting = n.type === 'bpmn:StartEvent' && n.isInterrupting === false ? ' isInterrupting="false"' : '';
  const eventGateway =
    n.type === 'bpmn:EventBasedGateway'
      ? `${n.instantiate ? ' instantiate="true"' : ''}${n.eventGatewayType === 'Parallel' ? ' eventGatewayType="Parallel"' : ''}`
      : '';
  const attrs = ` id="${esc(n.id)}"${name}${called}${compensation}${message}${script}${interrupting}${eventGateway}${defaultFlowId ? ` default="${esc(defaultFlowId)}"` : ''}`;
  const isEvent =
    n.type === 'bpmn:StartEvent' ||
    n.type === 'bpmn:EndEvent' ||
    n.type === 'bpmn:IntermediateThrowEvent' ||
    n.type === 'bpmn:IntermediateCatchEvent';
  if (!isEvent || !n.eventDefinition) return `    <${tag}${attrs} />`;
  return `    <${tag}${attrs}>\n      ${eventDefinitionXml(n)}\n    </${tag}>`;
}

function flowSemanticXml(e: Edge, kind: Edge['kind'] = e.kind): string {
  const tag = kind === 'association' ? 'association' : kind === 'message' ? 'messageFlow' : 'sequenceFlow';
  const name = kind === 'association' || !e.label ? '' : ` name="${esc(e.label)}"`;
  const message = kind === 'message' ? refAttr('messageRef', e.ref) : '';
  const head = `    <bpmn:${tag} id="${esc(e.id)}" sourceRef="${esc(e.sourceId)}" targetRef="${esc(e.targetId)}"${name}${message}`;
  const children = [
    ...docChildren(e.description),
    ...(kind === 'sequence' && e.condition
      ? [`<bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">${esc(e.condition)}</bpmn:conditionExpression>`]
      : []),
  ];
  if (children.length === 0) return `${head} />`;
  return `${head}>\n${children.map(child => `      ${child}`).join('\n')}\n    </bpmn:${tag}>`;
}

// Container of a node: its subprocess. A boundary event lives in its host's scope.
// Dangling or non-subprocess references fall back to the process level (fail open).
function containerResolver(nodes: RenderGraph['nodes']) {
  const byId = new Map(nodes.map(n => [n.id, n] as const));
  const subIds = new Set(nodes.filter(n => isSubprocessType(n.type)).map(n => n.id));
  const containerId = (n: RenderGraph['nodes'][number]): string | null => {
    if (n.attachedTo) {
      // A boundary event is a flow element of its host's scope. For a task inside a
      // subprocess that is the subprocess; for a subprocess it is the parent scope.
      const host = byId.get(n.attachedTo);
      return host?.subprocessId && subIds.has(host.subprocessId) ? host.subprocessId : null;
    }
    return n.subprocessId && subIds.has(n.subprocessId) ? n.subprocessId : null;
  };
  return { containerId };
}

function subProcessXml(n: RenderGraph['nodes'][number], inner: string, defaultFlowId?: string): string {
  const name = n.name ? ` name="${esc(n.name)}"` : '';
  const tag =
    n.type === 'bpmn:Transaction' ? 'bpmn:transaction' : n.type === 'bpmn:AdHocSubProcess' ? 'bpmn:adHocSubProcess' : 'bpmn:subProcess';
  const transaction = n.type === 'bpmn:Transaction'
    ? `${n.transaction?.method ? ` method="${esc(n.transaction.method)}"` : ''}${n.transaction?.protocol ? ` protocol="${esc(n.transaction.protocol)}"` : ''}`
    : '';
  const eventSubprocess = n.type === 'bpmn:SubProcess' && n.triggeredByEvent ? ' triggeredByEvent="true"' : '';
  const head = `    <${tag} id="${esc(n.id)}"${name}${transaction}${eventSubprocess}${defaultFlowId ? ` default="${esc(defaultFlowId)}"` : ''}`;
  return `${head}>\n${inner}\n    </${tag}>`;
}

// Process-level semantics: subprocess children nest inside their subprocess; a flow
// nests there only when both endpoints share the container.
function emitSemantics(
  nodes: RenderGraph['nodes'],
  edges: Edge[],
  defaults: Map<string, string>,
): string {
  const { containerId } = containerResolver(nodes);
  const byId = new Map(nodes.map(n => [n.id, n] as const));
  const flowContainer = (e: Edge): string | null => {
    const a = byId.get(e.sourceId);
    const b = byId.get(e.targetId);
    if (!a || !b) return null;
    const ca = containerId(a);
    return ca === containerId(b) ? ca : null;
  };
  // Every flow node lists its sequence flows, as bpmn-js writes them: the layout engine reads
  // `incoming`/`outgoing` to tell splits and joins apart.
  const flowRefs = new Map<string, string[]>();
  const addRef = (id: string, ref: string) => flowRefs.set(id, [...(flowRefs.get(id) ?? []), ref]);
  for (const e of edges) if (e.kind === 'sequence') addRef(e.targetId, `<bpmn:incoming>${esc(e.id)}</bpmn:incoming>`);
  for (const e of edges) if (e.kind === 'sequence') addRef(e.sourceId, `<bpmn:outgoing>${esc(e.id)}</bpmn:outgoing>`);
  const emitted = new Set<string>();
  const groupRefs = groupCategoryValues(nodes);
  // Artifacts and root elements are not FlowElements, so they cannot carry the ref.
  const NO_GROUP_REF: Record<string, true> = {
    'bpmn:Group': true,
    'bpmn:TextAnnotation': true,
    'bpmn:DataObjectReference': true,
    'bpmn:DataStoreReference': true,
  };

  // The schema lists a scope's flow elements first, then its artifacts.
  const isArtifact = (type: string) => type === 'bpmn:TextAnnotation' || type === 'bpmn:Group';

  const emitContainer = (container: string | null): string => {
    const out: string[] = [];
    const artifacts: string[] = [];
    for (const n of nodes) {
      if (emitted.has(n.id) || containerId(n) !== container) continue;
      emitted.add(n.id);
      let xml = isSubprocessType(n.type)
        ? subProcessXml(n, emitContainer(n.id), defaults.get(n.id))
        : nodeSemanticXml(n, defaults.get(n.id));
      if (n.loop && (isSubprocessType(n.type) || n.type === 'bpmn:CallActivity' || n.type.endsWith('Task'))) {
        xml = appendChild(xml, loopXml(n.loop));
      }
      if (n.type === 'bpmn:ScriptTask' && n.script) {
        xml = appendChild(xml, `<bpmn:script>${esc(n.script)}</bpmn:script>`);
      }
      const cv = n.group && !NO_GROUP_REF[n.type] ? groupRefs.get(n.group) ?? null : null;
      // Schema order: documentation, categoryValueRef, then incoming and outgoing.
      xml = prependChildren(xml, [...(cv ? [`<bpmn:categoryValueRef>${esc(cv)}</bpmn:categoryValueRef>`] : []), ...(flowRefs.get(n.id) ?? [])]);
      xml = prependChildren(xml, docChildren(n.description));
      (isArtifact(n.type) ? artifacts : out).push(xml);
    }
    for (const e of edges) {
      if (flowContainer(e) === container) (e.kind === 'association' ? artifacts : out).push(flowSemanticXml(e));
    }
    return [...out, ...artifacts].join('\n');
  };

  return emitContainer(null);
}

// Flagged flows count only when leaving a gateway or an activity; several flags resolve to the smallest id.
const canHaveDefault = (type: string): boolean =>
  /Gateway$/.test(type) || type.endsWith('Task') || type === 'bpmn:CallActivity' || isSubprocessType(type);

function defaultFlowIds(graph: RenderGraph): Map<string, string> {
  const flagged = new Map<string, string[]>();
  for (const f of graph.flows) {
    if (!f.default) continue;
    const arr = flagged.get(f.from) ?? [];
    arr.push(f.id);
    flagged.set(f.from, arr);
  }
  const out = new Map<string, string>();
  for (const n of graph.nodes) {
    if (!canHaveDefault(n.type)) continue;
    const ids = flagged.get(n.id);
    if (!ids || !ids.length) continue;
    out.set(n.id, [...ids].sort()[0]);
  }
  return out;
}

// Boundary shapes carry the host reference; other nodes keep the plain shape.
function nodeShapeEl(n: RenderGraph['nodes'][number], bmap: Map<string, Bounds>): string {
  const b = bmap.get(n.id);
  if (!b) return '';
  const extra = isSubprocessType(n.type) ? ' isExpanded="true"' : '';
  return shapeEl(`Shape_${n.id}`, n.id, b, extra);
}

// Subprocess bounds cover its own cell plus its children, padded; boundary shapes hug
// their host's bottom-right corner. Runs before pool/lane bounds so those include them.
function applyContainerBounds(nodes: RenderGraph['nodes'], bmap: Map<string, Bounds>): void {
  const { containerId } = containerResolver(nodes);

  for (const sub of nodes) {
    if (!isSubprocessType(sub.type)) continue;
    const own = bmap.get(sub.id);
    if (!own) continue;
    const bs = [
      own,
      // Boundary events are not children; their shape is anchored to the host below.
      ...nodes.filter(n => !n.attachedTo && containerId(n) === sub.id)
        .map(n => bmap.get(n.id))
        .filter((b): b is Bounds => !!b),
    ];
    const minX = Math.min(...bs.map(b => b.x)) - SUBPROCESS_PAD;
    const minY = Math.min(...bs.map(b => b.y)) - SUBPROCESS_PAD;
    const maxX = Math.max(...bs.map(b => b.x + b.width)) + SUBPROCESS_PAD;
    const maxY = Math.max(...bs.map(b => b.y + b.height)) + SUBPROCESS_PAD;
    bmap.set(sub.id, { x: minX, y: minY, width: maxX - minX, height: maxY - minY });
  }

  for (const n of nodes) {
    if (!n.attachedTo) continue;
    const host = bmap.get(n.attachedTo);
    if (!host) continue;
    bmap.set(n.id, {
      x: host.x + host.width - BOUNDARY_OVERHANG,
      y: host.y + host.height - BOUNDARY_OVERHANG,
      width: BOUNDARY_SIZE,
      height: BOUNDARY_SIZE,
    });
  }
}

// Lane membership is a RichGraph invariant: when lanes exist, every flow node
// must name one. Reject instead of emitting a shape with no flowNodeRef.
function assertLaneMembership(graph: RenderGraph): void {
  if (graph.lanes.length === 0) return;
  const laneIds = new Set(graph.lanes.map((lane) => lane.id));
  for (const node of graph.nodes) {
    if (ARTIFACT_TYPES[node.type]) continue;
    if (node.laneId !== undefined && laneIds.has(node.laneId)) continue;
    throw new Error(
      `graphToXml: ${node.type} ${node.id} has no lane membership (laneId=${node.laneId ?? 'undefined'})`,
    );
  }
}

// A subprocess child is drawn inside its subprocess, so it belongs to the lane (and pool) of the
// outermost subprocess around it, whatever lane the graph names for it.
function withSubprocessLanes(graph: RenderGraph): RenderGraph {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const outermost = (n: RenderGraph['nodes'][number]) => {
    const seen = new Set<string>();
    let current = n;
    while (current.subprocessId && byId.has(current.subprocessId) && !seen.has(current.id)) {
      seen.add(current.id);
      current = byId.get(current.subprocessId)!;
    }
    return current;
  };
  const nodes = graph.nodes.map((n) => {
    const laneId = n.subprocessId ? outermost(n).laneId : n.laneId;
    return laneId === n.laneId ? n : { ...n, laneId };
  });
  return { ...graph, nodes };
}

export function graphToXml(input: RenderGraph): string {
  const graph = withSubprocessLanes(input);
  assertLaneMembership(graph);
  const edges = flowsToEdges(graph);
  const bmap = new Map<string, Bounds>();
  for (const n of graph.nodes) bmap.set(n.id, nodeBounds(n.type, n.center, n.scale));
  applyContainerBounds(graph.nodes, bmap);
  const rootExtras = rootExtrasXml(graph.nodes, graph.roots);

  // A lone black box is a collaboration too: without it the pool and its name would be lost.
  if (graph.pools.length >= 2 || graph.pools[0]?.blackBox) return buildMultiPool(graph, edges, bmap, rootExtras);

  const hasLanes = graph.lanes.length > 0;

  if (!hasLanes) return buildSimple(graph, edges, bmap, rootExtras);
  return buildWithLanes(graph, edges, bmap, rootExtras);
}

function buildSimple(graph: RenderGraph, edges: Edge[], bmap: Map<string, Bounds>, rootExtras: string): string {
  const processId = graph.processId ?? graph.pools[0]?.processId ?? 'Process_1';
  const defaults = defaultFlowIds(graph);
  const semantics = emitSemantics(graph.nodes, edges, defaults);
  const shapes = graph.nodes.map(n => nodeShapeEl(n, bmap)).filter(Boolean).join('\n');
  const edgesXml = edges
    .map(e => { const sb = bmap.get(e.sourceId); const tb = bmap.get(e.targetId); return sb && tb ? edgeEl(e, sb, tb) : ''; })
    .filter(Boolean).join('\n');

  return wrap('', processXml(processId, semantics, '', graph.processDescription), processId, shapes, edgesXml, rootExtras);
}

function computeLaneBoundaries(
  sortedLanes: { id: string }[],
  laneNodeMap: Map<string, string[]>,
  bmap: Map<string, Bounds>,
  poolContentTop: number,
  poolContentBottom: number,
): number[] {
  const content = sortedLanes.map(lane => {
    const ids = laneNodeMap.get(lane.id) ?? [];
    const arr = ids.map(id => bmap.get(id)).filter((b): b is Bounds => !!b);
    if (!arr.length) return null;
    return { minY: Math.min(...arr.map(b => b.y)), maxY: Math.max(...arr.map(b => b.y + b.height)) };
  });

  const n = sortedLanes.length;
  const boundaries: number[] = [poolContentTop];
  for (let i = 1; i < n; i++) {
    const prev = content[i - 1];
    const cur = content[i];
    const floor = boundaries[boundaries.length - 1] + 1; // lanes must keep positive height
    if (prev && cur) {
      boundaries.push(Math.max(floor, (prev.maxY + cur.minY) / 2));
    } else {
      const remaining = poolContentBottom - boundaries[boundaries.length - 1];
      boundaries.push(boundaries[boundaries.length - 1] + remaining / (n - i + 1));
    }
  }
  const last = boundaries[boundaries.length - 1];
  boundaries.push(n > 0 ? Math.max(poolContentBottom, last + 1) : poolContentBottom);
  return boundaries;
}

function buildWithLanes(graph: RenderGraph, edges: Edge[], bmap: Map<string, Bounds>, rootExtras: string): string {
  const processId = graph.processId ?? graph.pools[0]?.processId ?? 'Process_1';
  const collabId = 'Collaboration_1';
  const participantId = graph.pools[0]?.participantId ?? 'Participant_1';
  const poolName = graph.pools[0]?.name ?? graph.processName ?? 'Process';

  const sortedLanes = [...graph.lanes].sort((a, b) => a.order - b.order);
  const laneNodeMap = new Map<string, string[]>();
  for (const n of graph.nodes) {
    if (n.laneId) {
      const arr = laneNodeMap.get(n.laneId) ?? [];
      arr.push(n.id);
      laneNodeMap.set(n.laneId, arr);
    }
  }

  // Lane semantic
  const laneSetXml = buildLaneSetXml('LaneSet_1', sortedLanes, laneNodeMap);

  const defaults = defaultFlowIds(graph);
  const semantics = [laneSetXml, emitSemantics(graph.nodes, edges, defaults)].join('\n');

  // Pool/lane bounds
  const poolBounds = poolBoundsFor([...bmap.values()]);

  const poolContentTop = poolBounds.y + POOL_HEADER;
  const poolContentBottom = poolBounds.y + poolBounds.height;
  const laneBoundaries = computeLaneBoundaries(sortedLanes, laneNodeMap, bmap, poolContentTop, poolContentBottom);

  const laneIndices = new Map(sortedLanes.map((lane, i) => [lane.id, i] as const));
  const laneBounds = new Map<string, Bounds>();
  const resolveLaneBounds = (index: number): Bounds => {
    const lane = sortedLanes[index];
    const own: Bounds = {
      x: poolBounds.x + POOL_HEADER,
      y: laneBoundaries[index],
      width: poolBounds.width - POOL_HEADER,
      height: laneBoundaries[index + 1] - laneBoundaries[index],
    };
    let bottom = own.y + own.height;
    for (const child of sortedLanes) {
      if (child.parentLaneId !== lane.id) continue;
      const childIndex = laneIndices.get(child.id);
      if (childIndex === undefined) continue;
      const childBounds = resolveLaneBounds(childIndex);
      bottom = Math.max(bottom, childBounds.y + childBounds.height);
    }
    const resolved = { ...own, height: Math.max(1, bottom - own.y) };
    laneBounds.set(lane.id, resolved);
    return resolved;
  };
  for (let i = 0; i < sortedLanes.length; i++) {
    if (sortedLanes[i].parentLaneId === undefined) resolveLaneBounds(i);
  }
  const laneShapes = sortedLanes.map((lane, i) => {
    const lb = laneBounds.get(lane.id) ?? {
      x: poolBounds.x + POOL_HEADER,
      y: laneBoundaries[i],
      width: poolBounds.width - POOL_HEADER,
      height: laneBoundaries[i + 1] - laneBoundaries[i],
    };
    return shapeEl(`Shape_${lane.id}`, lane.id, lb);
  });

  const shapes = [
    shapeEl(`Shape_${participantId}`, participantId, poolBounds, ' isHorizontal="true"'),
    ...laneShapes,
    ...graph.nodes.map(n => nodeShapeEl(n, bmap)),
  ].join('\n');

  const edgesXml = edges
    .map(e => { const sb = bmap.get(e.sourceId); const tb = bmap.get(e.targetId); return sb && tb ? edgeEl(e, sb, tb) : ''; })
    .filter(Boolean).join('\n');

  const collab = `  <bpmn:collaboration id="${esc(collabId)}">\n${participantXml(participantId, poolName, processId, graph.pools[0]?.description)}\n  </bpmn:collaboration>`;
  return wrap(collab, processXml(processId, semantics, '', graph.processDescription), collabId, shapes, edgesXml, rootExtras);
}

// Two or more pools: one collaboration, one process per pool, cross-pool flows as message flows.
function buildMultiPool(graph: RenderGraph, edges: Edge[], bmap: Map<string, Bounds>, rootExtras: string): string {
  const collabId = 'Collaboration_1';
  const defaults = defaultFlowIds(graph);
  const laneById = new Map(graph.lanes.map(l => [l.id, l]));
  const poolIndexById = new Map(graph.pools.map((p, i) => [p.id, i + 1] as const));

  // element → pool index. Lane-less artifacts inherit the pool of their association
  // partner or (for a Group) one of their members; anything else falls back to Process_1.
  const nodePool = new Map<string, number>();
  for (const n of graph.nodes) {
    const lane = n.laneId ? laneById.get(n.laneId) : undefined;
    const pool = lane?.poolId ? poolIndexById.get(lane.poolId) : undefined;
    if (pool !== undefined) nodePool.set(n.id, pool);
  }
  for (const n of graph.nodes) {
    if (nodePool.has(n.id)) continue;
    if (n.type === 'bpmn:Group') {
      const member = graph.nodes.find((m) => m.group === n.name && nodePool.has(m.id));
      if (member) nodePool.set(n.id, nodePool.get(member.id)!);
      continue;
    }
    const assoc = edges.find(
      (e) => e.kind === 'association' && (e.sourceId === n.id || e.targetId === n.id),
    );
    const other = assoc ? (assoc.sourceId === n.id ? assoc.targetId : assoc.sourceId) : undefined;
    const pool = other ? nodePool.get(other) : undefined;
    if (pool !== undefined) nodePool.set(n.id, pool);
  }
  // Anything left (and lanes without a pool) belongs to the first pool that can hold a process.
  const firstProcessIndex = graph.pools.findIndex((pool) => !pool.blackBox) + 1 || 1;
  for (const n of graph.nodes) {
    if (!nodePool.has(n.id)) nodePool.set(n.id, firstProcessIndex);
  }

  const flowPool = (id: string): number | undefined =>
    nodePool.get(id) ?? poolIndexById.get(id);
  const intraByPool = new Map<number, Edge[]>();
  const messageEdges: Edge[] = [];
  for (const e of edges) {
    const sp = flowPool(e.sourceId);
    const tp = flowPool(e.targetId);
    if (sp === undefined || tp === undefined) continue;
    const participantEndpoint =
      poolIndexById.has(e.sourceId) || poolIndexById.has(e.targetId);
    if ((sp === tp && !participantEndpoint) || e.kind === 'association') {
      const arr = intraByPool.get(sp) ?? [];
      arr.push(e);
      intraByPool.set(sp, arr);
    } else {
      messageEdges.push(e);
    }
  }

  const participants: string[] = [];
  const processBlocks: string[] = [];
  const participantShapes: string[] = [];
  const laneShapes: string[] = [];
  const participantRef = new Map<string, string>();

  // Horizontal extent is shared so participants line up; vertical extent comes from
  // the lane bands, so a pool covers its own rows and never leaves a gap to the next.
  const allBes = graph.nodes.map(n => bmap.get(n.id)).filter((b): b is Bounds => !!b);
  // Black boxes only: no shape to span, so the bands get a default width.
  const globalMinX = (allBes.length > 0 ? Math.min(...allBes.map(b => b.x)) : EMPTY_SPAN.min) - PAD;
  const globalMaxX = (allBes.length > 0 ? Math.max(...allBes.map(b => b.x + b.width)) : EMPTY_SPAN.max) + PAD;
  const LANE_BAND_PX = 4 * CELL_SIZE;
  const BAND_HALF_PX = LANE_BAND_PX / 2;

  let laneOffset = 0;
  graph.pools.forEach((pool, i) => {
    const index = i + 1;
    if (pool.blackBox) {
      // No process: a participant of its own, one row high, as wide as the other pools.
      const participantId = pool.participantId ?? `Participant_${index}`;
      participantRef.set(pool.id, participantId);
      participants.push(participantXml(participantId, pool.name, undefined, pool.description));
      const bounds: Bounds = {
        x: globalMinX - POOL_HEADER,
        y: Math.round((laneOffset * 4 + 2) * CELL_SIZE - BLACK_BOX_HEIGHT / 2),
        width: globalMaxX - globalMinX + POOL_HEADER,
        height: BLACK_BOX_HEIGHT,
      };
      laneOffset += 1;
      participantShapes.push(shapeEl(`Shape_${participantId}`, participantId, bounds, ' isHorizontal="true"'));
      bmap.set(pool.id, bounds);
      return;
    }
    const processId = pool.processId ?? `Process_${index}`;
    const sortedLanes = graph.lanes
      .filter(l => (l.poolId ? l.poolId === pool.id : index === firstProcessIndex))
      .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const poolNodes = graph.nodes.filter(n => nodePool.get(n.id) === index);
    const laneNodeMap = new Map<string, string[]>();
    for (const n of poolNodes) {
      if (!n.laneId) continue;
      const arr = laneNodeMap.get(n.laneId) ?? [];
      arr.push(n.id);
      laneNodeMap.set(n.laneId, arr);
    }

    const poolFlows = intraByPool.get(index) ?? [];
    const semantics = [
      buildLaneSetXml(`LaneSet_${index}`, sortedLanes, laneNodeMap),
      emitSemantics(poolNodes, poolFlows, defaults),
    ].join('\n');
    processBlocks.push(processXml(processId, semantics, '', index === firstProcessIndex ? graph.processDescription : undefined));

    const participantId = pool.participantId ?? `Participant_${index}`;
    participantRef.set(pool.id, participantId);
    participants.push(participantXml(participantId, pool.name, processId, pool.description));

    const laneCount = Math.max(sortedLanes.length, 1);
    const bandTop = (laneOffset * 4 + 2) * CELL_SIZE - BAND_HALF_PX;
    const bandBottom = ((laneOffset + laneCount - 1) * 4 + 2) * CELL_SIZE + BAND_HALF_PX;
    const bounds: Bounds = {
      x: globalMinX - POOL_HEADER,
      y: Math.round(bandTop),
      width: globalMaxX - globalMinX + POOL_HEADER,
      height: Math.round(bandBottom - bandTop),
    };
    laneOffset += laneCount;
    participantShapes.push(shapeEl(`Shape_${participantId}`, participantId, bounds, ' isHorizontal="true"'));
    // Message-flow DI needs the participant bounds under the RichGraph pool id.
    bmap.set(pool.id, bounds);

    // Equal split: every lane in a pool gets the same height. A parent lane
    // expands to cover its child lanes so nested DI stays inside its parent.
    const laneHeight = bounds.height / laneCount;
    const laneIndices = new Map(sortedLanes.map((lane, li) => [lane.id, li] as const));
    const laneBounds = new Map<string, Bounds>();
    const resolveLaneBounds = (index: number): Bounds => {
      const lane = sortedLanes[index];
      const own: Bounds = {
        x: bounds.x + POOL_HEADER,
        y: Math.round(bounds.y + index * laneHeight),
        width: bounds.width - POOL_HEADER,
        height: Math.round(laneHeight),
      };
      let bottom = own.y + own.height;
      for (const child of sortedLanes) {
        if (child.parentLaneId !== lane.id) continue;
        const childIndex = laneIndices.get(child.id);
        if (childIndex === undefined) continue;
        const childBounds = resolveLaneBounds(childIndex);
        bottom = Math.max(bottom, childBounds.y + childBounds.height);
      }
      const resolved = { ...own, height: Math.max(1, bottom - own.y) };
      laneBounds.set(lane.id, resolved);
      return resolved;
    };
    for (let li = 0; li < sortedLanes.length; li++) {
      if (sortedLanes[li].parentLaneId === undefined) resolveLaneBounds(li);
    }
    sortedLanes.forEach((lane, li) => {
      const lb = laneBounds.get(lane.id) ?? {
        x: bounds.x + POOL_HEADER,
        y: Math.round(bounds.y + li * laneHeight),
        width: bounds.width - POOL_HEADER,
        height: Math.round(laneHeight),
      };
      laneShapes.push(shapeEl(`Shape_${lane.id}`, lane.id, lb));
    });
  });

  const messageFlowEdges = messageEdges.map((e) => ({
    ...e,
    sourceId: participantRef.get(e.sourceId) ?? e.sourceId,
    targetId: participantRef.get(e.targetId) ?? e.targetId,
  }));
  const collab = [
    `  <bpmn:collaboration id="${esc(collabId)}">`,
    ...participants,
    ...messageFlowEdges.map(e => flowSemanticXml(e, 'message')),
    `  </bpmn:collaboration>`,
  ].join('\n');

  const shapes = [
    ...participantShapes,
    ...laneShapes,
    ...graph.nodes.map(n => nodeShapeEl(n, bmap)),
  ].join('\n');

  // A flow between two pools must not run through a third one: nothing lays it out again when
  // the diagram has no process (black boxes only), so its static route goes around.
  const poolBoundsById = new Map(graph.pools.flatMap(pool => (bmap.has(pool.id) ? [[pool.id, bmap.get(pool.id)!] as const] : [])));
  const edgesXml = edges
    .map(e => {
      const sb = bmap.get(e.sourceId);
      const tb = bmap.get(e.targetId);
      if (!sb || !tb) return '';
      const between = poolBoundsById.has(e.sourceId) && poolBoundsById.has(e.targetId);
      const others = between ? [...poolBoundsById].filter(([id]) => id !== e.sourceId && id !== e.targetId).map(([, b]) => b) : [];
      return edgeEl(e, sb, tb, others);
    })
    .filter(Boolean).join('\n');

  return wrap(collab, processBlocks.join('\n'), collabId, shapes, edgesXml, rootExtras);
}

function wrap(
  collabBlock: string,
  processesXml: string,
  planeEl: string,
  shapes: string,
  edgesXml: string,
  rootExtras: string,
): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${XMLNS} id="Definitions_1">
${rootExtras ? rootExtras + '\n' : ''}${collabBlock ? collabBlock + '\n' : ''}${processesXml}
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="${esc(planeEl)}">
${shapes}
${edgesXml}
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;
}


