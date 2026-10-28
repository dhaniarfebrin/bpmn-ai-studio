import { BpmnModdle } from 'bpmn-moddle';
import { RichGraph } from '../richGraphSchema';

const NOW = '2026-01-01T00:00:00.000Z';

// A shop pool with one lane next to a black-box Client pool, joined by a message flow.
export function blackBoxGraph(over: Partial<RichGraph> = {}): RichGraph {
  return RichGraph.parse({
    version: 1,
    description: 'd',
    meta: { createdAt: NOW, updatedAt: NOW, originalPrompt: '', editHistory: [] },
    process: { id: 'P', name: 'Shop process', kind: 'collaboration' },
    pools: [
      { id: 'pool_shop', name: 'Shop' },
      { id: 'pool_client', name: 'Client', blackBox: true },
    ],
    lanes: [{ id: 'lane_sales', name: 'Sales', order: 0, poolId: 'pool_shop' }],
    elements: [
      { id: 'S', type: 'bpmn:StartEvent', name: 'Begin', laneId: 'lane_sales' },
      { id: 'T', type: 'bpmn:Task', name: 'Send invoice', laneId: 'lane_sales' },
      { id: 'E', type: 'bpmn:EndEvent', name: 'Done', laneId: 'lane_sales' },
    ],
    flows: [
      { id: 'F1', from: 'S', to: 'T', kind: 'sequence' },
      { id: 'F2', from: 'T', to: 'E', kind: 'sequence' },
      { id: 'M1', from: 'T', to: 'pool_client', kind: 'message' },
    ],
    ...over,
  });
}

type Bounds = { x: number; y: number; width: number; height: number };
type Defs = {
  rootElements: { $type: string; participants?: { id: string; name: string; processRef?: unknown }[] }[];
  diagrams: { plane: { planeElement: { $type: string; bpmnElement: { id: string }; bounds?: Bounds }[] } }[];
};

// Participant ids in declaration order and their DI bounds.
export async function participantShapes(xml: string) {
  const parsed = await new BpmnModdle().fromXML(xml);
  const defs = parsed.rootElement as unknown as Defs;
  const participants = defs.rootElements.find((el) => el.$type === 'bpmn:Collaboration')!.participants!;
  const ids = participants.map((p) => p.id);
  const shapes = new Map<string, Bounds>();
  for (const pe of defs.diagrams[0].plane.planeElement) {
    if (pe.$type === 'bpmndi:BPMNShape' && pe.bounds && ids.includes(pe.bpmnElement.id)) {
      shapes.set(pe.bpmnElement.id, pe.bounds);
    }
  }
  return { ids, shapes, participants };
}
