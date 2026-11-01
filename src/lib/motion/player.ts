import { EASE, REVEAL_ATTR, TEMPO } from './tokens';
import type { CursorPlan, Step, Timeline } from './timeline';

export type PlayEnv = {
  // Gets `data-reveal="playing"` for the run.
  root: Element;
  // Where a removed element's old graphics and the halos live for the run.
  layer: Element;
  // The cursor element and the element that shows its label. Optional: reduced motion has none.
  cursor?: { el: HTMLElement; label: HTMLElement | null };
  onStatus: (text: string | null) => void;
  // Called once when the run reaches its end or is skipped. Not called by cancel().
  onDone: (info: { skipped: boolean }) => void;
};

export type PlayHandle = {
  // Jumps to the end: removes everything the run added, then calls onDone.
  finish: () => void;
  // Same, without onDone (a new request, unmount, the diagram was cleared).
  cancel: () => void;
};

// Effect to keyframes. Every one starts from a pose and ends at the element's natural state.
function keyframes(step: Step): Keyframe[] {
  switch (step.effect) {
    case 'appear':
      return [{ opacity: 0, transform: step.from ?? TEMPO.appear.from }, { opacity: 1, transform: 'none' }];
    case 'fade':
      return [{ opacity: 0 }, { opacity: 1 }];
    case 'wipe':
      return [
        { clipPath: 'inset(0 100% 0 0)', opacity: 0.2 },
        { clipPath: 'inset(0 0% 0 0)', opacity: 1, offset: 0.7 },
        { clipPath: 'inset(0 0% 0 0)', opacity: 1 },
      ];
    case 'remove':
      return [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: 'scale(0.86)' },
      ];
    case 'pulse':
      return [{ transform: 'none' }, { transform: 'scale(1.07)', offset: 0.35 }, { transform: 'none' }];
    case 'glide':
      return [{ transform: `translate(${step.dx ?? 0}px, ${step.dy ?? 0}px)` }, { transform: 'none' }];
    default:
      return [];
  }
}

const SKIP_EVENTS = ['pointerdown', 'wheel', 'keydown', 'visibilitychange'] as const;

// Runs a timeline with the Web Animations API. Where the API is missing (jsdom) the run is instant.
export function play(timeline: Timeline, env: PlayEnv): PlayHandle {
  const { steps, total, cursor } = timeline;
  if (typeof Element === 'undefined' || typeof Element.prototype.animate !== 'function') {
    env.onDone({ skipped: false });
    return { finish: () => {}, cancel: () => {} };
  }

  const anims: Animation[] = [];
  const temp: Element[] = [];
  let ended = false;
  env.root.setAttribute(REVEAL_ATTR, 'playing');

  const mount = (node: Element) => {
    env.layer.appendChild(node);
    temp.push(node);
  };

  for (const step of steps) {
    const timing: KeyframeAnimationOptions = {
      duration: Math.max(1, step.dur),
      delay: step.at,
      easing: step.ease ?? EASE.linear,
      fill: 'backwards',
    };
    if (step.effect === 'draw' && step.path) {
      // A flow draws along its waypoints; its arrowhead shows only when the line arrives.
      const len = (step.length ?? 0) + 2;
      const dash = `${len} ${len}`;
      anims.push(
        step.path.animate(
          [
            { strokeDasharray: dash, strokeDashoffset: len },
            { strokeDasharray: dash, strokeDashoffset: 0 },
          ],
          timing,
        ),
      );
      if (step.marker) {
        anims.push(
          step.path.animate(
            [{ markerEnd: 'none' }, { markerEnd: 'none', offset: 0.96 }, { markerEnd: step.marker }],
            { ...timing, easing: EASE.linear },
          ),
        );
      }
    } else if (step.effect === 'undraw' && step.path) {
      if (step.node) mount(step.node);
      const len = (step.length ?? 0) + 2;
      const dash = `${len} ${len}`;
      const forward = { ...timing, fill: 'forwards' as const };
      anims.push(
        step.path.animate(
          [
            { strokeDasharray: dash, strokeDashoffset: 0, opacity: 1 },
            { strokeDasharray: dash, strokeDashoffset: -len, opacity: 0.2 },
          ],
          forward,
        ),
        step.path.animate([{ markerEnd: 'none' }, { markerEnd: 'none' }], forward),
      );
    } else if (step.effect === 'remove' && step.target) {
      if (step.node) mount(step.node);
      anims.push(step.target.animate(keyframes(step), { ...timing, fill: 'forwards' }));
    } else if (step.effect === 'halo' && step.node) {
      mount(step.node);
      anims.push(
        step.node.animate(
          [
            { opacity: 0, transform: 'scale(0.96)' },
            { opacity: 1, offset: 0.25 },
            { opacity: 0, transform: 'scale(1.14)' },
          ],
          { ...timing, fill: 'both' },
        ),
      );
    } else if (step.target && step.effect !== 'none') {
      anims.push(step.target.animate(keyframes(step), timing));
    }
  }

  if (cursor && env.cursor) anims.push(...animateCursor(env.cursor.el, cursor));

  // One rAF loop: only to change the status text (and the cursor label) when it changes.
  const statuses = steps.filter((step) => step.status).sort((a, b) => a.at - b.at);
  const t0 = performance.now();
  let shown: string | null = null;
  let raf = 0;
  const setStatus = (now: number) => {
    let text: string | null = null;
    for (const step of statuses) {
      if (step.at <= now - t0) text = step.status ?? null;
      else break;
    }
    if (text === shown) return;
    shown = text;
    env.onStatus(text);
    if (text && env.cursor?.label) env.cursor.label.textContent = text.replace(/…$/, '');
  };
  const tick = (now: number) => {
    setStatus(now);
    raf = requestAnimationFrame(tick);
  };
  setStatus(t0);
  raf = requestAnimationFrame(tick);

  const end = (notify: boolean, skipped: boolean) => {
    if (ended) return;
    ended = true;
    cancelAnimationFrame(raf);
    clearTimeout(timer);
    for (const anim of anims) anim.cancel();
    for (const node of temp) node.remove();
    env.root.removeAttribute(REVEAL_ATTR);
    env.onStatus(null);
    off();
    if (notify) env.onDone({ skipped });
  };

  // Any interaction skips to the end. Capture phase, so it runs before the canvas handles the event.
  const skip = () => end(true, true);
  for (const name of SKIP_EVENTS) document.addEventListener(name, skip, true);
  const off = () => {
    for (const name of SKIP_EVENTS) document.removeEventListener(name, skip, true);
  };
  // Ends when every animation has run, with a timer as a safety net.
  void Promise.all(anims.map((anim) => anim.finished)).then(
    () => end(true, false),
    () => {},
  );
  const timer = setTimeout(() => end(true, false), total + 1500);
  return { finish: () => end(true, true), cancel: () => end(false, true) };
}

// One transform animation through all visits, one opacity animation in and out.
function animateCursor(el: HTMLElement, plan: CursorPlan): Animation[] {
  return [
    el.animate(
      plan.frames.map((frame) => ({
        offset: frame.offset,
        transform: `translate(${frame.x}px, ${frame.y}px)`,
        easing: frame.easing,
      })),
      { duration: plan.duration, fill: 'none' },
    ),
    el.animate(
      [
        { opacity: 0, offset: 0 },
        { opacity: 1, offset: plan.fadeIn },
        { opacity: 1, offset: plan.fadeOut },
        { opacity: 0, offset: 1 },
      ],
      { duration: plan.duration },
    ),
  ];
}
