import { createModdle, detectTarget } from '../bpmnModdle';

interface DiElement {
  $type: string;
  id?: string;
  bpmnElement?: { id?: string };
  waypoint?: unknown[];
  bounds?: unknown;
  planeElement?: DiElement[];
}

// Structural DI problems of a BPMN XML string: an edge with fewer than two waypoints, a shape
// without bounds. The XSD catches the same, but is skipped when xmllint is not installed.
export async function diIssues(xml: string): Promise<string[]> {
  const { rootElement } = await createModdle(detectTarget(xml)).fromXML(xml);
  const issues: string[] = [];
  for (const diagram of (rootElement.diagrams ?? []) as { plane?: DiElement }[]) {
    for (const el of diagram.plane?.planeElement ?? []) {
      const name = `${el.$type} ${el.id ?? el.bpmnElement?.id ?? '?'}`;
      if (el.$type === 'bpmndi:BPMNEdge' && (el.waypoint?.length ?? 0) < 2) issues.push(`${name}: fewer than 2 waypoints`);
      if (el.$type === 'bpmndi:BPMNShape' && !el.bounds) issues.push(`${name}: no bounds`);
    }
  }
  return issues;
}
