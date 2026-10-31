import type { BpmnModdle, ModdleElement } from 'bpmn-moddle';
import { createModdle, detectTarget } from './bpmnModdle';
import { edgeWaypoints } from './diWaypoints';
import { recordDiagnostic } from './diagnostics';
import type { Bounds } from './coordSystem';

type Moddle = BpmnModdle & {
  create(type: string, attrs: object): ModdleElement;
  toXML(element: ModdleElement, options: { format: boolean }): Promise<{ xml: string }>;
};

interface Ref {
  id?: string;
  $type: string;
  $parent?: Ref;
  sourceRef?: Ref | Ref[];
  targetRef?: Ref | Ref[];
}

interface DiNode {
  $type: string;
  bpmnElement?: Ref;
  bounds?: Bounds;
  waypoint?: unknown[];
}

const first = (ref: Ref | Ref[] | undefined): Ref | undefined => (Array.isArray(ref) ? ref[0] : ref);

// Both ends of a connection as the elements whose shapes it joins. A data association hangs
// off its activity, so that end is the parent.
function ends(flow: Ref): [Ref | undefined, Ref | undefined] {
  if (flow.$type === 'bpmn:DataInputAssociation') return [first(flow.sourceRef), flow.$parent];
  if (flow.$type === 'bpmn:DataOutputAssociation') return [flow.$parent, first(flow.targetRef)];
  return [first(flow.sourceRef), first(flow.targetRef)];
}

// A BPMNEdge with fewer than two waypoints fails the BPMN DI schema, and the engine rejects it.
function hasBareEdge(xml: string): boolean {
  for (const open of xml.matchAll(/<((?:[\w.-]+:)?)BPMNEdge\b[^>]*?(\/?)>/g)) {
    if (open[2]) return true;
    const body = xml.slice(open.index + open[0].length, xml.indexOf(`</${open[1]}BPMNEdge>`, open.index));
    if ((body.match(/<(?:[\w.-]+:)?waypoint\b/g)?.length ?? 0) < 2) return true;
  }
  return false;
}

// Gives every edge of the XML two or more waypoints, taken from the shapes it joins. Valid XML
// comes back untouched (same string); XML that cannot be parsed comes back as it was.
export async function ensureEdgeWaypoints(xml: string): Promise<string> {
  if (!hasBareEdge(xml)) return xml;
  try {
    const moddle = createModdle(detectTarget(xml)) as Moddle;
    const { rootElement } = await moddle.fromXML(xml);
    let changed = false;
    const unresolved: string[] = [];
    for (const diagram of (rootElement.diagrams ?? []) as { plane?: { planeElement?: DiNode[] } }[]) {
      const elements = diagram.plane?.planeElement ?? [];
      const bounds = new Map<string, Bounds>();
      for (const el of elements) {
        if (el.$type === 'bpmndi:BPMNShape' && el.bpmnElement?.id && el.bounds) bounds.set(el.bpmnElement.id, el.bounds);
      }
      for (const el of elements) {
        if (el.$type !== 'bpmndi:BPMNEdge' || !el.bpmnElement || (el.waypoint?.length ?? 0) >= 2) continue;
        const [source, target] = ends(el.bpmnElement);
        const sb = source?.id ? bounds.get(source.id) : undefined;
        const tb = target?.id ? bounds.get(target.id) : undefined;
        if (!sb || !tb) {
          unresolved.push(el.bpmnElement.id ?? '?');
          continue;
        }
        el.waypoint = edgeWaypoints(sb, tb).map(p => moddle.create('dc:Point', p));
        changed = true;
      }
    }
    if (unresolved.length > 0) {
      recordDiagnostic('warn', 'Edge without waypoints left as is', `no shape at an end of: ${unresolved.join(', ')}`);
    }
    if (!changed) return xml;
    return (await moddle.toXML(rootElement, { format: true })).xml;
  } catch (err) {
    recordDiagnostic('warn', 'Edge waypoints not repaired', err instanceof Error ? err.message : String(err));
    return xml;
  }
}
