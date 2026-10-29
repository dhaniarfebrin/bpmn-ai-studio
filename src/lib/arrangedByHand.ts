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

// x, y, width and height of every shape by element id. Waypoints and label boxes are left out: the
// user did not place them. Null when the XML cannot be read here.
function shapeBounds(xml: string): Map<string, string> | null {
  if (typeof DOMParser === 'undefined') return null;
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) return null;
  const bounds = new Map<string, string>();
  for (const shape of Array.from(doc.getElementsByTagNameNS(DI_NS, 'BPMNShape'))) {
    const id = shape.getAttribute('bpmnElement');
    const box = Array.from(shape.children).find((el) => el.namespaceURI === DC_NS && el.localName === 'Bounds');
    if (id && box) {
      bounds.set(id, ['x', 'y', 'width', 'height'].map((name) => Number(box.getAttribute(name))).join(','));
    }
  }
  return bounds;
}

// Whether a canvas holds a shape whose bounds are not those of the same shape in the XML the app last
// wrote: moved, resized or added. A rename, a property edit or a delete leaves the arrangement alone.
// When either XML cannot be read it assumes the user arranged it.
export function shapeBoundsDiffer(appXml: string | null, canvasXml: string): boolean {
  const app = appXml === null ? null : shapeBounds(appXml);
  const canvas = app && shapeBounds(canvasXml);
  if (!app || !canvas) return true;
  return [...canvas].some(([id, box]) => app.get(id) !== box);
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

export function clearArrangedByHand(diagramId: string = getPageDiagramId()): void {
  if (isTabStale()) return;
  try {
    getStorage()?.removeItem(scopedKey(ARRANGED_STORAGE_KEY, diagramId));
  } catch {
    // Same as above.
  }
}
