export type Task = [id: string, x: number, y: number];
export type Edge = [id: string, from: string, to: string, points: Array<[number, number]>];

const NS =
  'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI"';

const shape = (id: string, x: number, y: number, width = 100, height = 80) =>
  `<bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}"><dc:Bounds x="${x}" y="${y}" width="${width}" height="${height}"/></bpmndi:BPMNShape>`;

const edgeDi = (edges: Edge[]) =>
  edges
    .map(
      ([id, , , points]) =>
        `<bpmndi:BPMNEdge id="${id}_di" bpmnElement="${id}">${points.map(([x, y]) => `<di:waypoint x="${x}" y="${y}"/>`).join('')}</bpmndi:BPMNEdge>`,
    )
    .join('');

const flows = (edges: Edge[]) =>
  edges.map(([id, from, to]) => `<bpmn:sequenceFlow id="${id}" sourceRef="${from}" targetRef="${to}"/>`).join('');

const wrap = (process: string, di: string) => `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="D">
  <bpmn:process id="P" isExecutable="false">${process}</bpmn:process>
  <bpmndi:BPMNDiagram id="BD"><bpmndi:BPMNPlane id="BP" bpmnElement="P">${di}</bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;

// Tasks are 100 x 80 in one process; each edge carries its own waypoints.
export function taskDiagram(tasks: Task[], edges: Edge[] = []): string {
  return wrap(
    `${tasks.map(([id]) => `<bpmn:task id="${id}"/>`).join('')}${flows(edges)}`,
    `${tasks.map(([id, x, y]) => shape(id, x, y)).join('')}${edgeDi(edges)}`,
  );
}

// One lane (the process has no participant) over x 0..600, y 0..300, holding the tasks.
export function laneDiagram(tasks: Task[]): string {
  const refs = tasks.map(([id]) => `<bpmn:flowNodeRef>${id}</bpmn:flowNodeRef>`).join('');
  return wrap(
    `<bpmn:laneSet id="LS"><bpmn:lane id="L">${refs}</bpmn:lane></bpmn:laneSet>${tasks.map(([id]) => `<bpmn:task id="${id}"/>`).join('')}`,
    `${shape('L', 0, 0, 600, 300)}${tasks.map(([id, x, y]) => shape(id, x, y)).join('')}`,
  );
}

// An expanded subprocess S (x 0..600, y 0..300) holding the tasks.
export function subprocessDiagram(tasks: Task[]): string {
  return wrap(
    `<bpmn:subProcess id="S">${tasks.map(([id]) => `<bpmn:task id="${id}"/>`).join('')}</bpmn:subProcess>`,
    `${shape('S', 0, 0, 600, 300)}${tasks.map(([id, x, y]) => shape(id, x, y)).join('')}`,
  );
}
