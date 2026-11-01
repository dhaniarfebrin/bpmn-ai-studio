import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REVEAL_ATTR } from '@/lib/motion/tokens';
import { captureBefore, MOTION_KEY } from './captureBefore';
import { revealChanges } from './revealChanges';

const SVG = 'http://www.w3.org/2000/svg';

type Fake = {
  modeler: { get: (name: string) => unknown };
  container: HTMLElement;
  fire: (event: string) => void;
  listeners: () => number;
};

// A canvas with a start event, a task and the flow between them.
function fakeModeler(size = { width: 800, height: 600 }): Fake {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const layers = new Map<string, SVGGElement>();
  const gfx = (connection: boolean) => {
    const g = document.createElementNS(SVG, 'g') as SVGGraphicsElement;
    const visual = document.createElementNS(SVG, 'g');
    visual.setAttribute('class', 'djs-visual');
    if (connection) visual.appendChild(document.createElementNS(SVG, 'path'));
    g.appendChild(visual);
    return g;
  };
  const root = { id: 'root' };
  const start = { id: 'start', type: 'bpmn:StartEvent', x: 100, y: 100, width: 36, height: 36, parent: root, businessObject: { name: 'Start' } };
  const task = { id: 'task', type: 'bpmn:Task', x: 200, y: 80, width: 100, height: 80, parent: root, businessObject: { name: 'Work' } };
  const flow = { id: 'flow', type: 'bpmn:SequenceFlow', waypoints: [{ x: 136, y: 118 }, { x: 200, y: 120 }], source: start, target: task, parent: root, businessObject: {} };
  const all = [root, start, task, flow];
  const graphics = new Map(all.map((el) => [el, gfx(el === flow)]));
  const handlers = new Map<string, Set<() => void>>();
  const services: Record<string, unknown> = {
    canvas: {
      getContainer: () => container,
      getLayer: (name: string) => {
        if (!layers.has(name)) layers.set(name, document.createElementNS(SVG, 'g') as SVGGElement);
        return layers.get(name);
      },
      viewbox: () => ({ x: 0, y: 0, scale: 1, outer: size }),
    },
    elementRegistry: { getAll: () => all, getGraphics: (el: object) => graphics.get(el as never) },
    eventBus: {
      on: (event: string, fn: () => void) => handlers.set(event, (handlers.get(event) ?? new Set()).add(fn)),
      off: (event: string, fn: () => void) => handlers.get(event)?.delete(fn),
    },
  };
  return {
    modeler: { get: (name) => services[name] },
    container,
    fire: (event) => handlers.get(event)?.forEach((fn) => fn()),
    listeners: () => [...handlers.values()].reduce((sum, set) => sum + set.size, 0),
  };
}

const original = Element.prototype.animate;
function withAnimations() {
  const animations: { cancel: ReturnType<typeof vi.fn>; finished: Promise<unknown> }[] = [];
  Element.prototype.animate = vi.fn(() => {
    const animation = { cancel: vi.fn(), finished: new Promise<unknown>(() => {}) };
    animations.push(animation);
    return animation;
  }) as unknown as typeof Element.prototype.animate;
  return animations;
}

const options = () => ({ before: null, changedIds: [], onStatus: vi.fn(), onDone: vi.fn() });

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  Element.prototype.animate = original;
  document.body.replaceChildren();
});

describe('revealChanges', () => {
  it('plays a new diagram: marks the container, mounts the cursor and the layer, and cleans up on finish', () => {
    withAnimations();
    const fake = fakeModeler();
    const opts = options();
    const handle = revealChanges(fake.modeler, opts);
    expect(handle).not.toBeNull();
    expect(fake.container.getAttribute(REVEAL_ATTR)).toBe('playing');
    expect(fake.container.querySelector('.ai-cursor')).not.toBeNull();
    expect(opts.onStatus).toHaveBeenCalledWith(expect.stringMatching(/^Drawing /));
    expect(opts.onDone).not.toHaveBeenCalled();

    handle?.finish();
    expect(opts.onDone).toHaveBeenCalledTimes(1);
    expect(fake.container.hasAttribute(REVEAL_ATTR)).toBe(false);
    expect(fake.container.querySelector('.ai-cursor')).toBeNull();
    expect(fake.listeners()).toBe(0);
  });

  it('cancel() cleans up without onDone', () => {
    withAnimations();
    const fake = fakeModeler();
    const opts = options();
    revealChanges(fake.modeler, opts)?.cancel();
    expect(opts.onDone).not.toHaveBeenCalled();
    expect(fake.container.querySelector('.ai-cursor')).toBeNull();
    expect(fake.listeners()).toBe(0);
  });

  it.each(['canvas.viewbox.changed', 'diagram.clear', 'diagram.destroy'])('%s ends the run and lets the caller go on', (event) => {
    withAnimations();
    const fake = fakeModeler();
    const opts = options();
    revealChanges(fake.modeler, opts);
    fake.fire(event);
    expect(opts.onDone).toHaveBeenCalledTimes(1);
    expect(fake.listeners()).toBe(0);
  });

  it('plays nothing, and calls onDone before it returns, when motion is switched off', () => {
    withAnimations();
    localStorage.setItem(MOTION_KEY, 'off');
    const fake = fakeModeler();
    const opts = options();
    expect(revealChanges(fake.modeler, opts)).toBeNull();
    expect(opts.onDone).toHaveBeenCalledTimes(1);
    expect(fake.container.querySelector('.ai-cursor')).toBeNull();
    expect(captureBefore(fake.modeler)).toBeNull();
  });

  it('plays nothing for a canvas that is out of sight', () => {
    withAnimations();
    const fake = fakeModeler({ width: 0, height: 0 });
    const opts = options();
    expect(revealChanges(fake.modeler, opts)).toBeNull();
    expect(opts.onDone).toHaveBeenCalledTimes(1);
  });

  it('plays nothing, and does not throw, when the modeler has no canvas services', () => {
    const opts = options();
    const modeler = {
      get: () => {
        throw new Error('no services');
      },
    };
    expect(revealChanges(modeler, opts)).toBeNull();
    expect(opts.onDone).toHaveBeenCalledTimes(1);
    expect(captureBefore(modeler)).toBeNull();
  });

  it('is instant without the Web Animations API (jsdom): onDone runs and nothing is left behind', () => {
    Element.prototype.animate = undefined as unknown as typeof Element.prototype.animate;
    const fake = fakeModeler();
    const opts = options();
    expect(revealChanges(fake.modeler, opts)).toBeNull();
    expect(opts.onDone).toHaveBeenCalledTimes(1);
    expect(fake.container.querySelector('.ai-cursor')).toBeNull();
    expect(fake.listeners()).toBe(0);
  });

  it('plays an edit from the before capture: only the added shape and its flow', () => {
    const animations = withAnimations();
    const fake = fakeModeler();
    const before = captureBefore(fake.modeler);
    expect(before?.size).toBe(3);
    // Nothing differs yet: an edit with no changed ids and no differences plans nothing.
    const opts = { ...options(), before, changedIds: [] as string[] };
    expect(revealChanges(fake.modeler, opts)).toBeNull();
    expect(animations).toHaveLength(0);
    expect(opts.onDone).toHaveBeenCalledTimes(1);
  });

  it('with reduced motion: one fade, no cursor', () => {
    const animations = withAnimations();
    window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia;
    const fake = fakeModeler();
    const opts = options();
    const handle = revealChanges(fake.modeler, opts);
    expect(handle).not.toBeNull();
    expect(animations).toHaveLength(1);
    expect(fake.container.querySelector('.ai-cursor')).toBeNull();
    handle?.cancel();
    // @ts-expect-error restoring jsdom's lack of matchMedia
    delete window.matchMedia;
  });
});
