import { beforeEach, describe, expect, it } from 'vitest';
import { setCurrentLocale } from '@/i18n';
import { TEMPO } from '@/lib/motion/tokens';
import type { Step } from '@/lib/motion/timeline';
import type { BeforeMap, RevealEl } from './captureBefore';
import { bfsRanks, chooseMode, pathLength, planEdit, planGenerate, planReduced, type View } from './planReveal';

const SVG = 'http://www.w3.org/2000/svg';
const view: View = { x: 0, y: 0, scale: 1, width: 3000, height: 2000 };

function gfx(connection: boolean): SVGGraphicsElement {
  const g = document.createElementNS(SVG, 'g') as SVGGraphicsElement;
  const visual = document.createElementNS(SVG, 'g');
  visual.setAttribute('class', 'djs-visual');
  if (connection) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('marker-end', 'url(#marker-1)');
    visual.appendChild(path);
  }
  g.appendChild(visual);
  return g;
}

function shape(id: string, type: string, x: number, y: number, w = 100, h = 80, name = id, extra: Partial<RevealEl> = {}): RevealEl {
  return { id, type, name, x, y, w, h, gfx: gfx(false), ...extra };
}
function flow(id: string, source: RevealEl, target: RevealEl, type = 'bpmn:SequenceFlow'): RevealEl {
  const a = { x: source.x + source.w, y: source.y + source.h / 2 };
  const b = { x: target.x, y: target.y + target.h / 2 };
  return { id, type, name: '', x: a.x, y: Math.min(a.y, b.y), w: b.x - a.x, h: Math.abs(b.y - a.y), waypoints: [a, b], source: source.id, target: target.id, gfx: gfx(true) };
}
function label(owner: RevealEl): RevealEl {
  return { id: `${owner.id}_label`, type: 'label', name: owner.name, labelTarget: owner.id, x: owner.x, y: owner.y + owner.h + 4, w: 80, h: 14, gfx: gfx(false) };
}

// pool + lane, start -> check -> gateway -> (approve | reject) -> end; the start has a label.
function invoice(): RevealEl[] {
  const pool = shape('pool', 'bpmn:Participant', 0, 0, 1200, 400);
  const lane = shape('lane', 'bpmn:Lane', 30, 0, 1170, 400);
  const start = shape('start', 'bpmn:StartEvent', 100, 160, 36, 36, 'Invoice received');
  const check = shape('check', 'bpmn:UserTask', 200, 140);
  const gw = shape('gw', 'bpmn:ExclusiveGateway', 360, 155, 50, 50, 'OK?');
  const approve = shape('approve', 'bpmn:ServiceTask', 480, 60);
  const reject = shape('reject', 'bpmn:SendTask', 480, 240);
  const end = shape('end', 'bpmn:EndEvent', 680, 160, 36, 36, 'Paid');
  return [
    pool, lane, start, check, gw, approve, reject, end,
    flow('f1', start, check), flow('f2', check, gw), flow('f3', gw, approve), flow('f4', gw, reject), flow('f5', approve, end), flow('f6', reject, end),
    label(start),
  ];
}

const first = (steps: Step[], id: string, effect?: Step['effect']) =>
  (steps as (Step & { el?: RevealEl })[]).find((s) => s.el?.id === id && (!effect || s.effect === effect));
const at = (steps: Step[], id: string, effect?: Step['effect']) => first(steps, id, effect)?.at ?? NaN;

beforeEach(() => setCurrentLocale('en'));

describe('bfsRanks', () => {
  it('ranks by distance from the start along sequence flows', () => {
    const els = invoice();
    const nodes = els.filter((e) => !e.waypoints && e.type !== 'label' && !/Participant|Lane/.test(e.type));
    const rank = bfsRanks(nodes, els.filter((e) => e.waypoints));
    expect([rank.get('start'), rank.get('check'), rank.get('gw'), rank.get('approve'), rank.get('reject'), rank.get('end')]).toEqual([0, 1, 2, 3, 3, 4]);
  });

  it('puts a boundary event on its task, nodes in a subprocess after it, and loops last', () => {
    const task = shape('task', 'bpmn:UserTask', 100, 100);
    const boundary = shape('b', 'bpmn:BoundaryEvent', 130, 160, 36, 36, 'b', { host: 'task' });
    const sub = shape('sub', 'bpmn:SubProcess', 300, 100, 300, 200);
    const inner = shape('inner', 'bpmn:StartEvent', 320, 160, 36, 36, 'inner', { parent: 'sub' });
    const a = shape('a', 'bpmn:Task', 800, 100);
    const c = shape('c', 'bpmn:Task', 800, 300);
    const rank = bfsRanks([task, boundary, sub, inner, a, c], [flow('f1', task, sub), flow('f2', a, c), flow('f3', c, a)]);
    expect(rank.get('task')).toBe(0);
    expect(rank.get('b')).toBe(0);
    expect(rank.get('sub')).toBe(1);
    expect(rank.get('inner')).toBe(2);
    // a <-> c is a loop with no entry: ranked after the rest.
    expect(rank.get('a')).toBeGreaterThan(2);
    expect(rank.get('c')).toBeGreaterThan(rank.get('a') as number);
  });
});

describe('chooseMode', () => {
  const map = (els: RevealEl[]): BeforeMap => new Map(els.map((e) => [e.id, e]));
  it('generates on an empty canvas, the blank start event, a missing capture and a foreign diagram', () => {
    const after = invoice();
    expect(chooseMode(after, null)).toBe('generate');
    expect(chooseMode(after, map([]))).toBe('generate');
    expect(chooseMode(after, map([shape('StartEvent_1', 'bpmn:StartEvent', 0, 0)]))).toBe('generate');
    expect(chooseMode(after, map([shape('other', 'bpmn:Task', 0, 0)]))).toBe('generate');
  });
  it('edits when an element of the old diagram is still there', () => {
    expect(chooseMode(invoice(), map(invoice()))).toBe('edit');
  });
});

describe('planGenerate', () => {
  it('wipes the containers first, then nodes in flow order', () => {
    const { steps } = planGenerate(invoice(), view);
    expect(first(steps, 'pool')?.effect).toBe('wipe');
    const pool = at(steps, 'pool', 'wipe');
    const nodes = ['start', 'check', 'gw', 'approve', 'end'].map((id) => at(steps, id, 'appear'));
    expect(pool).toBeLessThan(nodes[0]);
    for (let i = 1; i < nodes.length; i++) expect(nodes[i]).toBeGreaterThan(nodes[i - 1]);
    // Parallel branches appear within a short time of each other, both between the gateway and the end.
    const branches = [at(steps, 'approve', 'appear'), at(steps, 'reject', 'appear')];
    expect(Math.abs(branches[0] - branches[1])).toBeLessThan(150);
    for (const b of branches) {
      expect(b).toBeGreaterThan(at(steps, 'gw', 'appear'));
      expect(b).toBeLessThan(at(steps, 'end', 'appear'));
    }
  });

  it('draws a flow after its source appears, holding the arrowhead, and the target lands with the line', () => {
    const { steps } = planGenerate(invoice(), view);
    const draw = first(steps, 'f1', 'draw');
    expect(draw?.marker).toBe('url(#marker-1)');
    expect(draw?.length).toBe(pathLength([{ x: 136, y: 178 }, { x: 200, y: 180 }]));
    expect(at(steps, 'f1', 'draw')).toBeGreaterThan(at(steps, 'start', 'appear'));
    expect(at(steps, 'f1', 'draw')).toBeLessThan(at(steps, 'check', 'appear'));
  });

  it('shows a label with its owner and names the element in the status line', () => {
    const { steps } = planGenerate(invoice(), view);
    expect(at(steps, 'start_label', 'fade')).toBeGreaterThan(at(steps, 'start', 'appear'));
    expect(first(steps, 'start', 'appear')?.status).toBe('Drawing Invoice received…');
    expect(first(steps, 'pool', 'wipe')?.status).toBe('Drawing pool…');
    expect(first(steps, 'lane', 'wipe')?.status).toBeNull();
  });

  it('fades data objects and message flows in at the end', () => {
    const els = invoice();
    els.push(shape('data', 'bpmn:DataObjectReference', 300, 300, 36, 50));
    els.push(flow('msg', els[2], els[7], 'bpmn:MessageFlow'));
    const { steps } = planGenerate(els, view);
    expect(first(steps, 'data')?.effect).toBe('fade');
    expect(first(steps, 'msg')?.effect).toBe('fade');
    expect(at(steps, 'data')).toBeGreaterThan(at(steps, 'end', 'appear') - 200);
  });

  it('ends within the cap and gives the cursor a plan', () => {
    const plan = planGenerate(invoice(), view);
    expect(plan.total).toBeLessThanOrEqual(TEMPO.capGenerate(invoice().length));
    expect(plan.total).toBeLessThanOrEqual(2500);
    expect(plan.cursor).not.toBeNull();
  });

  it('ends a 30-element diagram by 2.5 s', () => {
    const els: RevealEl[] = [shape('p', 'bpmn:Participant', 0, 0, 5000, 400)];
    let prev = shape('n0', 'bpmn:StartEvent', 60, 100, 36, 36);
    els.push(prev);
    for (let i = 1; i < 15; i++) {
      const next = shape(`n${i}`, 'bpmn:Task', 60 + i * 160, 100);
      els.push(next, flow(`f${i}`, prev, next));
      prev = next;
    }
    const plan = planGenerate(els, { ...view, width: 6000 });
    expect(plan.total).toBeLessThanOrEqual(2500);
    expect(plan.total).toBeGreaterThan(1500);
  });

  it('groups 270 elements into at most 14 beats and stays within the cap', () => {
    const els: RevealEl[] = [shape('p', 'bpmn:Participant', 0, 0, 40000, 400)];
    let prev = shape('n0', 'bpmn:StartEvent', 60, 100, 36, 36);
    els.push(prev);
    for (let i = 1; i < 135; i++) {
      const next = shape(`n${i}`, 'bpmn:Task', 60 + i * 160, 100);
      els.push(next, flow(`f${i}`, prev, next));
      prev = next;
    }
    const plan = planGenerate(els, { ...view, width: 50000 });
    const starts = new Set(
      (plan.steps as (Step & { el?: RevealEl })[]).filter((s) => s.effect === 'appear').map((s) => Math.round(s.at * 1000)),
    );
    expect(starts.size).toBeLessThanOrEqual(14);
    expect(plan.total).toBeLessThanOrEqual(2500);
  });

  it('plans nothing for shapes outside the viewbox, but still draws every flow', () => {
    const els = invoice();
    const plan = planGenerate(els, { ...view, width: 300, height: 200 });
    const ids = new Set((plan.steps as (Step & { el?: RevealEl })[]).map((s) => s.el?.id));
    expect(ids.has('start')).toBe(true);
    expect(ids.has('end')).toBe(false);
    expect(ids.has('f6')).toBe(true);
  });
});

describe('planEdit', () => {
  // The edit: f4 (gateway to reject) and its target go, check is renamed, a reminder is added before the end and
  // the end moves right.
  function edited(): { before: BeforeMap; after: RevealEl[]; changed: string[] } {
    const base = invoice();
    const before: BeforeMap = new Map(base.map((e) => [e.id, e]));
    const after = invoice().filter((e) => !['reject', 'f4', 'f6'].includes(e.id));
    const byId = (id: string) => after.find((e) => e.id === id) as RevealEl;
    byId('check').name = 'Check the invoice';
    byId('end').x += 200;
    const remind = shape('remind', 'bpmn:ServiceTask', 680, 140, 100, 80, 'Send reminder');
    after.push(remind, flow('f7', remind, byId('end')), label(remind));
    return { before, after, changed: ['check', 'remind', 'f7'] };
  }

  it('removes first, then moves, then updates, then adds, each in its own phase', () => {
    const { before, after, changed } = edited();
    const { steps } = planEdit(after, before, changed, view);
    const removed = at(steps, 'reject', 'remove');
    const undrawn = at(steps, 'f4', 'undraw');
    const moved = at(steps, 'end', 'glide');
    const pulse = at(steps, 'check', 'pulse');
    const added = at(steps, 'remind', 'appear');
    expect(Math.max(removed, undrawn)).toBeLessThan(moved);
    expect(moved).toBeLessThan(pulse);
    expect(pulse).toBeLessThan(added);
    expect(first(steps, 'check', 'halo')).toBeDefined();
  });

  it('keeps the old graphics of a removed element as a ghost and glides a moved one from its old place', () => {
    const { before, after, changed } = edited();
    const { steps } = planEdit(after, before, changed, view);
    expect(first(steps, 'reject', 'remove')?.node).toBe(before.get('reject')?.gfx);
    expect(first(steps, 'f4', 'undraw')?.node).toBe(before.get('f4')?.gfx);
    const glide = first(steps, 'end', 'glide');
    expect([glide?.dx, glide?.dy]).toEqual([-200, 0]);
  });

  it('draws an added flow after both ends are there, and fades the label of an added shape', () => {
    const { before, after, changed } = edited();
    const { steps } = planEdit(after, before, changed, view);
    expect(at(steps, 'f7', 'draw')).toBeGreaterThan(at(steps, 'remind', 'appear'));
    expect(at(steps, 'remind_label', 'fade')).toBeGreaterThan(at(steps, 'remind', 'appear'));
  });

  it('does not animate elements that did not change', () => {
    const { before, after, changed } = edited();
    const { steps } = planEdit(after, before, changed, view);
    for (const id of ['start', 'gw', 'approve', 'f1', 'f3', 'pool']) expect(first(steps, id)).toBeUndefined();
  });

  it('names each step in the status line', () => {
    const { before, after, changed } = edited();
    const statuses = planEdit(after, before, changed, view).steps.map((s) => s.status).filter(Boolean);
    expect(statuses).toContain('Removing reject…');
    expect(statuses).toContain('Removing a connection…');
    expect(statuses).toContain('Making room…');
    expect(statuses).toContain('Updating Check the invoice…');
    expect(statuses).toContain('Adding Send reminder…');
  });

  it('ends within the edit cap', () => {
    const { before, after, changed } = edited();
    const plan = planEdit(after, before, changed, view);
    expect(plan.total).toBeLessThanOrEqual(1200);
    expect(plan.cursor).not.toBeNull();
  });

  it('redraws a connection whose route changed', () => {
    const base = invoice();
    const before: BeforeMap = new Map(base.map((e) => [e.id, e]));
    const after = invoice();
    const f3 = after.find((e) => e.id === 'f3') as RevealEl;
    f3.waypoints = [{ x: 410, y: 180 }, { x: 440, y: 100 }, { x: 480, y: 100 }];
    const { steps } = planEdit(after, before, [], view);
    expect(first(steps, 'f3', 'draw')).toBeDefined();
  });
});

describe('planReduced', () => {
  it('fades the whole drawing once for a new diagram, with no cursor and no transform', () => {
    const root = document.createElementNS(SVG, 'g');
    const plan = planReduced(invoice(), null, [], true, root);
    expect(plan.steps).toHaveLength(1);
    expect(plan.steps[0]).toMatchObject({ effect: 'fade', dur: 180, target: root });
    expect(plan.cursor).toBeNull();
    expect(plan.total).toBe(180);
  });

  it('fades only what an edit added; removals and moves are instant', () => {
    const base = invoice();
    const before: BeforeMap = new Map(base.map((e) => [e.id, e]));
    const after = invoice().filter((e) => e.id !== 'reject');
    after.push(shape('remind', 'bpmn:ServiceTask', 680, 140), label(shape('remind', 'bpmn:ServiceTask', 680, 140)));
    const plan = planReduced(after, before, ['remind'], false, undefined);
    expect(plan.steps).toHaveLength(2);
    expect(plan.steps.every((s) => s.effect === 'fade' && !s.status)).toBe(true);
  });

  it('plans nothing for an edit that added nothing', () => {
    const base = invoice();
    const before: BeforeMap = new Map(base.map((e) => [e.id, e]));
    expect(planReduced(invoice(), before, ['check'], false, undefined).steps).toHaveLength(0);
  });
});
