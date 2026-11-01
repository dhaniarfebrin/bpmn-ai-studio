import { play, type PlayHandle } from '@/lib/motion/player';
import type { Timeline } from '@/lib/motion/timeline';
import { motionEnabled, readElements, services, type BeforeMap, type BusLike } from './captureBefore';
import { chooseMode, planEdit, planGenerate, planReduced, type View } from './planReveal';

export type RevealOptions = {
  // The canvas before the apply (captureBefore); null when it could not be read.
  before: BeforeMap | null;
  // Canvas ids the apply created or updated, in op order. Empty for a new diagram.
  changedIds: string[];
  // A diagram that replaces the old one whatever its ids (generated from an image).
  generate?: boolean;
  // The text of the step being drawn, null when none.
  onStatus: (text: string | null) => void;
  // The reveal ended, or there was nothing to play (then it runs before revealChanges returns).
  onDone: () => void;
};

export type RevealHandle = PlayHandle;

// The motion layer sits above every element layer.
const LAYER = 'ai-motion';
const LAYER_INDEX = 400;
// Any of these means the picture the run was planned for is gone.
const END_EVENTS = ['canvas.viewbox.changed', 'diagram.clear', 'diagram.destroy'];

const SVG = 'http://www.w3.org/2000/svg';

function mountCursor(container: HTMLElement) {
  const el = document.createElement('div');
  el.className = 'ai-cursor';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML =
    '<svg width="18" height="20" viewBox="0 0 18 20"><path d="M2 1.5 L15.5 10.2 L9.3 11.4 L6.2 17.6 Z" fill="#4f46e5" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>' +
    `<div class="ai-cursor-tag"><svg width="12" height="12" viewBox="0 0 24 24" fill="#fff" aria-hidden="true" xmlns="${SVG}"><path d="M12 2l2.2 6.3L20.5 10.5 14.2 12.7 12 19l-2.2-6.3L3.5 10.5l6.3-2.2z"/></svg><span></span></div>`;
  container.appendChild(el);
  return { el, label: el.querySelector<HTMLElement>('.ai-cursor-tag span') };
}

const reducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// Plays what the assistant just did on the canvas: a new diagram draws itself, an edit shows only what changed.
// The canvas and the model are final before this runs; animations never write them, so undo, export and selection
// work at once, and a finish or cancel leaves nothing to undo. Any interaction skips to the end.
// Returns null when nothing plays (then onDone has already run).
export function revealChanges(modeler: unknown, options: RevealOptions): RevealHandle | null {
  const { before, changedIds, generate, onStatus, onDone } = options;
  const none = (): null => {
    onDone();
    return null;
  };
  if (!motionEnabled() || typeof document === 'undefined' || document.hidden) return none();

  let plan: Timeline;
  let container: HTMLElement;
  let layer: SVGGElement;
  let bus: BusLike;
  const calm = reducedMotion();
  try {
    const { canvas, bus: eventBus } = services(modeler);
    bus = eventBus;
    container = canvas.getContainer();
    const box = canvas.viewbox();
    // Out of sight (a workspace is open over the canvas): there is nobody to draw for.
    if (!container.isConnected || box.outer.width <= 0 || box.outer.height <= 0) return none();
    const elements = readElements(modeler);
    const view: View = { x: box.x, y: box.y, scale: box.scale, width: box.outer.width, height: box.outer.height };
    const isGenerate = generate === true || chooseMode(elements, before) === 'generate';
    layer = canvas.getLayer(LAYER, LAYER_INDEX);
    if (calm) plan = planReduced(elements, before, changedIds, isGenerate, canvas.getLayer('base'));
    else plan = isGenerate || !before ? planGenerate(elements, view) : planEdit(elements, before, changedIds, view);
  } catch {
    // A reveal is a courtesy and must not break an apply.
    return none();
  }
  if (plan.steps.length === 0) return none();

  const cursor = !calm && plan.cursor ? mountCursor(container) : undefined;
  let handle: PlayHandle | null = null;
  let ended = false;
  const cleanup = () => {
    for (const event of END_EVENTS) bus.off(event, onEnd);
    cursor?.el.remove();
  };
  // The picture changed under the run: end it and let the caller go on (its onDone runs).
  const onEnd = () => handle?.finish();
  for (const event of END_EVENTS) bus.on(event, onEnd);

  handle = play(plan, {
    root: container,
    layer,
    cursor,
    onStatus,
    onDone: () => {
      ended = true;
      cleanup();
      onDone();
    },
  });
  // Without the Web Animations API the run is instant and has already ended.
  if (ended) return null;
  return {
    finish: () => handle?.finish(),
    cancel: () => {
      handle?.cancel();
      cleanup();
    },
  };
}
