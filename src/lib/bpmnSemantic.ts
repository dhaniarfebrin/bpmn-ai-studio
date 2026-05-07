import type BpmnModeler from 'bpmn-js/lib/Modeler';

export type SemanticNode = {
  id: string;
  type: string;
  name?: string;
  outgoing?: string[];
};

export type SemanticGraph = {
  nodes: SemanticNode[];
};

export function extractBpmnLogic(modeler: BpmnModeler): SemanticGraph {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const elementRegistry = (modeler as any).get('elementRegistry');
    if (!elementRegistry) return { nodes: [] };

    const allElements = elementRegistry.getAll();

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

        return {
          id: bo.id,
          type: bo.$type,
          ...(bo.name && { name: bo.name }),
          ...(outgoingIds.length > 0 && { outgoing: outgoingIds }),
        };
      })
      .sort((a: SemanticNode, b: SemanticNode) => a.id.localeCompare(b.id)); // Deterministic order

    return { nodes };
  } catch (err) {
    console.error('extractBpmnLogic error:', err);
    return { nodes: [] };
  }
}
