import { getPageDiagramId, isTabStale, scopedKey } from './workspace';

// Per-diagram flag: the user changed the canvas by hand, so the positions on it are theirs.
// Kept in workspace.ts SCOPED_BASE_KEYS so deleting a diagram and backups cover it.
export const ARRANGED_STORAGE_KEY = 'bpmn-studio.arranged.v1';

function getStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

const DI_NS = 'http://www.omg.org/spec/BPMN/20100524/DI';
const DC_NS = 'http://www.omg.org/spec/DD/20100524/DC';

type Placed = { kind: string; x: number; y: number; box: string };

// Position and size of every shape by element id, with the kind of element it shows. Waypoints and label
// boxes are left out: the user did not place them. A text annotation is left out too: renaming it resizes
// it. Null when the XML cannot be read here.
function arrangement(xml: string): Map<string, Placed> | null {
  if (typeof DOMParser === 'undefined') return null;
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) return null;
  const kinds = new Map<string, string>();
  for (const el of Array.from(doc.getElementsByTagName('*'))) {
    const id = el.getAttribute('id');
    if (id) kinds.set(id, el.localName);
  }
  const placed = new Map<string, Placed>();
  for (const shape of Array.from(doc.getElementsByTagNameNS(DI_NS, 'BPMNShape'))) {
    const id = shape.getAttribute('bpmnElement');
    const bounds = Array.from(shape.children).find((el) => el.namespaceURI === DC_NS && el.localName === 'Bounds');
    const kind = (id && kinds.get(id)) || '';
    if (!id || !bounds || kind === 'textAnnotation') continue;
    const [x, y, width, height] = ['x', 'y', 'width', 'height'].map((name) => Number(bounds.getAttribute(name)));
    placed.set(id, { kind, x, y, box: `${x},${y},${width},${height}` });
  }
  return placed;
}

// Every change event compares against the same app-written XML, so its parse is kept.
let baseline: { xml: string; placed: Map<string, Placed> | null } | null = null;
function baselineArrangement(xml: string): Map<string, Placed> | null {
  if (baseline?.xml !== xml) baseline = { xml, placed: arrangement(xml) };
  return baseline.placed;
}

// Whether a canvas holds a shape the user placed: moved, resized or added, against the XML the app last
// wrote. A rename, a property edit or a delete leaves the arrangement alone, and so do the two edits that
// resize shapes without the user choosing a size: deleting a lane grows its neighbours into the room, and
// replacing a shape's type gives it a fresh id at the old corner with the size of the new type.
// When either XML cannot be read it assumes the user arranged it.
export function shapeBoundsDiffer(appXml: string | null, canvasXml: string): boolean {
  const app = appXml === null ? null : baselineArrangement(appXml);
  const canvas = app && arrangement(canvasXml);
  if (!app || !canvas) return true;
  const gone = [...app].filter(([id]) => !canvas.has(id));
  const laneDeleted = gone.some(([, shape]) => shape.kind === 'lane');
  const freedCorners = new Set(gone.map(([, shape]) => `${shape.x},${shape.y}`));
  return [...canvas].some(([id, shape]) => {
    const was = app.get(id);
    if (!was) return !freedCorners.has(`${shape.x},${shape.y}`);
    return was.box !== shape.box && !(shape.kind === 'lane' && laneDeleted);
  });
}

export function isArrangedByHand(diagramId: string = getPageDiagramId()): boolean {
  try {
    return getStorage()?.getItem(scopedKey(ARRANGED_STORAGE_KEY, diagramId)) === '1';
  } catch {
    return false;
  }
}

export function markArrangedByHand(diagramId: string = getPageDiagramId()): void {
  if (isTabStale()) return;
  try {
    getStorage()?.setItem(scopedKey(ARRANGED_STORAGE_KEY, diagramId), '1');
  } catch {
    // Without the flag an edit lays the diagram out afresh; nothing else breaks.
  }
}

// Whether the flag was ever written for this diagram. A draft saved before the flag existed has none.
export function arrangedFlagKnown(diagramId: string = getPageDiagramId()): boolean {
  try {
    return getStorage()?.getItem(scopedKey(ARRANGED_STORAGE_KEY, diagramId)) != null;
  } catch {
    return true;
  }
}

// Writes "not arranged" rather than removing the key, so arrangedFlagKnown can tell it from no flag.
export function clearArrangedByHand(diagramId: string = getPageDiagramId()): void {
  if (isTabStale()) return;
  try {
    getStorage()?.setItem(scopedKey(ARRANGED_STORAGE_KEY, diagramId), '0');
  } catch {
    // Same as above.
  }
}
