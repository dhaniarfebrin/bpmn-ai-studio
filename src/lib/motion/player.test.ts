import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { play, type PlayEnv } from './player';
import { REVEAL_ATTR } from './tokens';
import type { Timeline } from './timeline';

type FakeAnim = { cancel: ReturnType<typeof vi.fn>; finished: Promise<unknown>; resolve: () => void };

function setup() {
  const anims: FakeAnim[] = [];
  const animate = vi.fn(function () {
    let resolve = () => {};
    const finished = new Promise<unknown>((res) => (resolve = () => res(undefined)));
    const anim: FakeAnim = { cancel: vi.fn(), finished, resolve };
    anims.push(anim);
    return anim;
  });
  Element.prototype.animate = animate as unknown as typeof Element.prototype.animate;
  const root = document.createElement('div');
  const layer = document.createElement('div');
  const cursor = document.createElement('div');
  const label = document.createElement('span');
  document.body.append(root, layer, cursor);
  const env: PlayEnv = {
    root,
    layer,
    cursor: { el: cursor, label },
    onStatus: vi.fn(),
    onDone: vi.fn(),
  };
  return { anims, animate, root, layer, env };
}

const target = () => document.createElement('div');

function timeline(extra: Partial<Timeline> = {}): Timeline {
  return {
    steps: [
      { effect: 'appear', at: 0, dur: 300, target: target(), status: 'Drawing A…' },
      { effect: 'fade', at: 100, dur: 200, target: target() },
    ],
    total: 300,
    cursor: null,
    ...extra,
  };
}

const original = Element.prototype.animate;
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  Element.prototype.animate = original;
  document.body.replaceChildren();
});

describe('play without the Web Animations API', () => {
  it('is instant: onDone runs at once and nothing is left behind', () => {
    const { env, root } = setup();
    // jsdom has no Element.animate.
    Element.prototype.animate = undefined as unknown as typeof Element.prototype.animate;
    play(timeline(), env);
    expect(env.onDone).toHaveBeenCalledTimes(1);
    expect(root.hasAttribute(REVEAL_ATTR)).toBe(false);
  });
});

describe('play', () => {
  it('marks the root while it plays and creates one animation per step', () => {
    const { env, root, animate } = setup();
    play(timeline(), env);
    expect(root.getAttribute(REVEAL_ATTR)).toBe('playing');
    expect(animate).toHaveBeenCalledTimes(2);
    expect(env.onStatus).toHaveBeenCalledWith('Drawing A…');
  });

  it('finish() cancels every animation, clears the marks and calls onDone once as skipped', () => {
    const { env, root, anims } = setup();
    const handle = play(timeline(), env);
    handle.finish();
    handle.finish();
    expect(anims.every((anim) => anim.cancel.mock.calls.length === 1)).toBe(true);
    expect(root.hasAttribute(REVEAL_ATTR)).toBe(false);
    expect(env.onStatus).toHaveBeenLastCalledWith(null);
    expect(env.onDone).toHaveBeenCalledTimes(1);
    expect(env.onDone).toHaveBeenCalledWith({ skipped: true });
  });

  it('cancel() does the same without onDone', () => {
    const { env, root } = setup();
    play(timeline(), env).cancel();
    expect(root.hasAttribute(REVEAL_ATTR)).toBe(false);
    expect(env.onDone).not.toHaveBeenCalled();
  });

  it('ends by itself when every animation has finished', async () => {
    const { env, anims } = setup();
    play(timeline(), env);
    for (const anim of anims) anim.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(env.onDone).toHaveBeenCalledWith({ skipped: false });
  });

  it('ends by the safety timer when an animation never finishes', async () => {
    const { env } = setup();
    play(timeline(), env);
    await vi.advanceTimersByTimeAsync(300 + 1500);
    expect(env.onDone).toHaveBeenCalledTimes(1);
  });

  it('skips on a pointer, wheel or key event, and removes its listeners', () => {
    for (const name of ['pointerdown', 'wheel', 'keydown']) {
      const { env } = setup();
      play(timeline(), env);
      document.dispatchEvent(new Event(name));
      expect(env.onDone).toHaveBeenCalledWith({ skipped: true });
    }
    const { env } = setup();
    const handle = play(timeline(), env);
    handle.cancel();
    document.dispatchEvent(new Event('pointerdown'));
    expect(env.onDone).not.toHaveBeenCalled();
  });

  it('puts a removed element into the layer for the run and takes it out at the end', () => {
    const { env, layer } = setup();
    const ghost = document.createElement('div');
    const visual = document.createElement('div');
    ghost.append(visual);
    const handle = play(
      { steps: [{ effect: 'remove', at: 0, dur: 260, target: visual, node: ghost }], total: 260, cursor: null },
      env,
    );
    expect(layer.contains(ghost)).toBe(true);
    handle.finish();
    expect(layer.contains(ghost)).toBe(false);
  });

  it('draws a flow with a dash animation and holds the arrowhead back', () => {
    const { env, animate } = setup();
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    play(
      { steps: [{ effect: 'draw', at: 0, dur: 200, path, length: 100, marker: 'url(#m)' }], total: 200, cursor: null },
      env,
    );
    expect(animate).toHaveBeenCalledTimes(2);
  });
});
