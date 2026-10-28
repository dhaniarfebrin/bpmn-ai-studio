import { BpmnModdle, type ModdleElement } from 'bpmn-moddle';

// bpmn-auto-layout draws a participant without a process as a small box near the left edge of
// the first pool. A black-box pool should read like its neighbours: as wide as the pools that
// hold a process. Widening keeps every message-flow end on the box, which only grows.
// Anything it does not fully understand comes back unchanged.

type El = ModdleElement;
type Box = { x: number; width: number };
type Moddle = BpmnModdle & { toXML(element: El, options: { format: boolean }): Promise<{ xml: string }> };

const list = (el: El | undefined, key: string): El[] => {
  const value = el?.[key];
  return Array.isArray(value) ? (value as El[]) : [];
};

export async function fitBlackBoxPools(xml: string): Promise<string> {
  try {
    const moddle = new BpmnModdle() as Moddle;
    const { rootElement: defs } = await moddle.fromXML(xml);
    const collab = list(defs, 'rootElements').find((root) => root.$type === 'bpmn:Collaboration');
    const plane = list(defs, 'diagrams')
      .map((diagram) => diagram.plane as El | undefined)
      .find((candidate) => (candidate?.bpmnElement as El | undefined)?.id === collab?.id);
    if (!collab || !plane) return xml;

    const boxes = new Map<string, Box>();
    for (const shape of list(plane, 'planeElement')) {
      const id = (shape.bpmnElement as El | undefined)?.id;
      if (shape.$type === 'bpmndi:BPMNShape' && id && shape.bounds) boxes.set(id, shape.bounds as Box);
    }
    const boxesOf = (withProcess: boolean) =>
      list(collab, 'participants')
        .filter((participant) => !!participant.processRef === withProcess)
        .map((participant) => boxes.get(participant.id ?? ''))
        .filter((box): box is Box => !!box);
    const pools = boxesOf(true);
    const blackBoxes = boxesOf(false);
    if (pools.length === 0 || blackBoxes.length === 0) return xml;

    const left = Math.min(...pools.map((box) => box.x));
    const right = Math.max(...pools.map((box) => box.x + box.width));
    let changed = false;
    for (const box of blackBoxes) {
      const x = Math.min(left, box.x);
      const width = Math.max(right, box.x + box.width) - x;
      if (x === box.x && width === box.width) continue;
      box.x = x;
      box.width = width;
      changed = true;
    }
    return changed ? (await moddle.toXML(defs, { format: true })).xml : xml;
  } catch {
    return xml;
  }
}
