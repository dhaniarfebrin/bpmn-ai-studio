import type BpmnModeler from 'bpmn-js/lib/Modeler';

export type SemanticNode = {
  id: string;
  t: string; // type
  n?: string; // name
  o?: string[]; // outgoing
  l?: string; // lane
};

export type LaneInfo = {
  id: string;
  n?: string; // name
};

export type PoolInfo = {
  id: string;
  n?: string; // name
};

export type SemanticGraph = {
  nodes: SemanticNode[];
  hasLanes?: boolean;
  hasPools?: boolean;
  lanes?: LaneInfo[];
  pools?: PoolInfo[];
};

export function extractBpmnLogic(modeler: BpmnModeler): SemanticGraph {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const elementRegistry = (modeler as any).get('elementRegistry');
    if (!elementRegistry) return { nodes: [], hasLanes: false, hasPools: false };

    const allElements = elementRegistry.getAll();

    // Deteksi Lane
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const laneElements = allElements.filter((el: any) => el.businessObject?.$type === 'bpmn:Lane');
    const hasLanes = laneElements.length > 0;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const lanes: LaneInfo[] = laneElements.map((el: any) => ({
      id: el.businessObject.id,
      n: el.businessObject.name,
    }));

    // Deteksi Pool (Participant)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const participantElements = allElements.filter((el: any) => el.businessObject?.$type === 'bpmn:Participant');
    const hasPools = participantElements.length > 0;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pools: PoolInfo[] = participantElements.map((el: any) => ({
      id: el.businessObject.id,
      n: el.businessObject.name,
    }));

    const nodes: SemanticNode[] = allElements
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .filter((el: any) => {
        const bo = el.businessObject;
        if (!bo) return false;
        // Include flow nodes only (Task, Gateway, Event, etc)
        // Skip labels, connections, diagram elements
        return (
          bo.$type &&
          (bo.$type.includes('FlowNode') ||
            bo.$type === 'bpmn:Task' ||
            bo.$type === 'bpmn:UserTask' ||
            bo.$type === 'bpmn:ServiceTask' ||
            bo.$type === 'bpmn:ScriptTask' ||
            bo.$type === 'bpmn:StartEvent' ||
            bo.$type === 'bpmn:EndEvent' ||
            bo.$type === 'bpmn:ExclusiveGateway' ||
            bo.$type === 'bpmn:ParallelGateway') &&
          !bo.id?.endsWith('_label') &&
          !bo.id?.includes('Flow_')
        );
      })
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .map((el: any) => {
        const bo = el.businessObject;
        const outgoingIds = el.outgoing
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ?.map((conn: any) => conn.businessObject?.targetRef?.id)
          .filter(Boolean) || [];

        // Deteksi apakah node ini berada di dalam sebuah Lane
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const parentLane = laneElements.find((lane: any) =>
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          lane.businessObject.flowNodeRef?.some((ref: any) => ref.id === bo.id)
        );

        return {
          id: bo.id,
          t: bo.$type.replace('bpmn:', ''),
          ...(bo.name && { n: bo.name }),
          ...(outgoingIds.length > 0 && { o: outgoingIds }),
          ...(parentLane && { l: parentLane.businessObject.id }),
        };
      })
      .sort((a: SemanticNode, b: SemanticNode) => a.id.localeCompare(b.id)); // Deterministic order

    return {
      nodes,
      hasLanes,
      hasPools,
      ...(hasLanes && { lanes }),
      ...(hasPools && { pools }),
    };
  } catch (err) {
    console.error('extractBpmnLogic error:', err);
    return { nodes: [], hasLanes: false, hasPools: false };
  }
}
