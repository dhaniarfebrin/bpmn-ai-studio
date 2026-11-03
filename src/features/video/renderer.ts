import { breakWord, fitText, memo } from '@/lib/video/textFit';
import { FORM_START, FORM_STEP, MAX_BRANCHES, fitRows, visibleBranches } from '@/lib/video/layout';
import type { Accent, FieldView, Scenario, Scene, Tr } from '@/lib/video/types';
import type { Box, Geometry, Pt } from './geometry';
import { drawJumpArc, drawMultiBadge, drawSubCard, drawSubprocessFrame, type Kit } from './renderer.sub';

/**
 * One `drawFrame(t)` that paints the whole video frame on a canvas: the camera over the diagram, the card with
 * what happens, the data caption. Light theme only. Ported from the spike; all text comes from the scenes or `tr`.
 */

const T = {
  bg0: '#F4F6FB', bg1: '#EAEFFB', surface: '#FFFFFF', ink: '#0F172A', ink2: '#334155', muted: '#64748B', line: '#E2E8F0',
  primary: '#4F46E5', primarySoft: '#EEF2FF', ok: '#16A34A', okSoft: '#DCFCE7', warn: '#D97706', warnSoft: '#FEF3C7',
  fail: '#DC2626', failSoft: '#FEE2E2', teal: '#0E7490', tealSoft: '#CFFAFE', shadow: 'rgba(15,23,42,0.14)',
};
const ACCENT: Record<Accent, string> = { primary: T.primary, warn: T.warn, fail: T.fail, teal: T.teal };
const SOFT: Record<Accent, string> = { primary: T.primarySoft, warn: T.warnSoft, fail: T.failSoft, teal: T.tealSoft };
const WASH: Record<Accent, string> = {
  primary: 'rgba(79,70,229,0.10)', warn: 'rgba(217,119,6,0.12)', fail: 'rgba(220,38,38,0.10)', teal: 'rgba(14,116,144,0.12)',
};
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
/** Layout is designed at 1920x1080 and scaled to the output size. */
export const LW = 1920;
export const LH = 1080;
const PANEL = { x: 64, y: 124, w: 1100, h: 716 };
const CARD = { x: 1196, y: 124, w: 660, h: 716 };

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const seg = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const easeInOut = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const easeOut = (k: number) => 1 - Math.pow(1 - k, 3);
const easeOutBack = (k: number) => {
  const c1 = 1.4;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
};

type Ctx = CanvasRenderingContext2D;
/** A scene placed on the timeline of its video. */
export type TimedScene = Scene & { i: number; t0: number };

export function timeline(scenario: Scenario): { scenes: TimedScene[]; total: number } {
  let t = 0;
  const scenes = scenario.scenes.map((s, i) => {
    const timed = { ...s, i, t0: t };
    t += s.dur;
    return timed;
  });
  return { scenes, total: t };
}

function rr(c: Ctx, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
}

interface TxtOpt {
  px?: number; w?: number; c?: string; a?: CanvasTextAlign; b?: CanvasTextBaseline; alpha?: number;
}
function txt(c: Ctx, s: string, x: number, y: number, o: TxtOpt = {}): number {
  c.save();
  c.font = `${o.w ?? 400} ${o.px ?? 24}px ${FONT}`;
  c.fillStyle = o.c ?? T.ink;
  c.textAlign = o.a ?? 'left';
  c.textBaseline = o.b ?? 'alphabetic';
  if (o.alpha !== undefined) c.globalAlpha *= o.alpha;
  c.fillText(s, x, y);
  const w = c.measureText(s).width;
  c.restore();
  return w;
}

let measureCtx: Ctx | null = null;
let measureFont = '';
function measure(s: string, px: number, weight = 400): number {
  measureCtx ??= document.createElement('canvas').getContext('2d')!;
  const font = `${weight} ${px}px ${FONT}`;
  if (font !== measureFont) {
    measureCtx.font = font;
    measureFont = font;
  }
  return measureCtx.measureText(s).width;
}
function wrapLinesRaw(s: string, maxW: number, px: number, weight = 400): string[] {
  const out: string[] = [];
  let line = '';
  const m = (t: string) => measure(t, px, weight);
  for (const w of s.split(' ')) {
    const pieces = m(w) > maxW ? breakWord(w, maxW, m) : [w];
    for (const piece of pieces) {
      const t = line ? `${line} ${piece}` : piece;
      if (m(t) > maxW && line) {
        out.push(line);
        line = piece;
      } else line = t;
    }
  }
  if (line) out.push(line);
  return out;
}
const wrapMemo = memo(
  (s: string, maxW: number, px: number, weight: number) => `${px}|${weight}|${maxW}|${s}`,
  wrapLinesRaw
);
/** Callers only slice and iterate the result, so the cached array is shared. */
const wrapLines = (s: string, maxW: number, px: number, weight = 400): string[] => wrapMemo(s, maxW, px, weight);
const fitMemo = memo(
  (s: string, maxW: number, px: number, weight: number) => `${px}|${weight}|${maxW}|${s}`,
  (s: string, maxW: number, px: number, weight: number) => fitText(s, maxW, (t) => measure(t, px, weight))
);
const fit = (s: string, maxW: number, px: number, weight = 400): string => fitMemo(s, maxW, px, weight);
const typed = (s: string, t: number, a: number, b: number) => s.slice(0, Math.floor(s.length * seg(t, a, b)));
const initial = (s: string) => (s.trim()[0] ?? '?').toUpperCase();

type GlyphKind = 'form' | 'auto' | 'decision' | 'start' | 'end' | 'check' | 'cross' | 'parallel' | 'loop' | 'merge' | 'mail' | 'bolt';
function glyph(c: Ctx, kind: GlyphKind, cx: number, cy: number, r: number, color: string) {
  c.save();
  c.strokeStyle = color;
  c.fillStyle = color;
  c.lineWidth = r * 0.14;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  const line = (...pts: [number, number][]) => {
    c.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? c.moveTo(cx + x * r, cy + y * r) : c.lineTo(cx + x * r, cy + y * r)));
    c.stroke();
  };
  if (kind === 'form') {
    c.beginPath(); c.arc(cx, cy - r * 0.28, r * 0.28, 0, Math.PI * 2); c.stroke();
    c.beginPath(); c.arc(cx, cy + r * 0.62, r * 0.55, Math.PI * 1.1, Math.PI * 1.9); c.stroke();
  } else if (kind === 'auto') {
    c.beginPath(); c.arc(cx, cy, r * 0.3, 0, Math.PI * 2); c.stroke();
    c.lineWidth = r * 0.2;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      c.beginPath(); c.moveTo(cx + Math.cos(a) * r * 0.5, cy + Math.sin(a) * r * 0.5);
      c.lineTo(cx + Math.cos(a) * r * 0.7, cy + Math.sin(a) * r * 0.7); c.stroke();
    }
  } else if (kind === 'decision') {
    c.beginPath(); c.moveTo(cx, cy - r * 0.7); c.lineTo(cx + r * 0.7, cy); c.lineTo(cx, cy + r * 0.7); c.lineTo(cx - r * 0.7, cy); c.closePath(); c.stroke();
  } else if (kind === 'start') {
    c.beginPath(); c.moveTo(cx - r * 0.25, cy - r * 0.45); c.lineTo(cx + r * 0.5, cy); c.lineTo(cx - r * 0.25, cy + r * 0.45); c.closePath(); c.fill();
  } else if (kind === 'end') {
    c.beginPath(); c.moveTo(cx - r * 0.35, cy + r * 0.6); c.lineTo(cx - r * 0.35, cy - r * 0.6); c.lineTo(cx + r * 0.5, cy - r * 0.3); c.lineTo(cx - r * 0.35, cy); c.stroke();
  } else if (kind === 'check') line([-0.45, 0], [-0.1, 0.35], [0.5, -0.35]);
  else if (kind === 'cross') { line([-0.4, -0.4], [0.4, 0.4]); line([0.4, -0.4], [-0.4, 0.4]); }
  else if (kind === 'parallel') { line([-0.55, -0.45], [0.55, -0.45]); line([-0.55, 0], [0.55, 0]); line([-0.55, 0.45], [0.55, 0.45]); }
  else if (kind === 'loop') {
    c.beginPath(); c.arc(cx, cy, r * 0.5, Math.PI * 0.2, Math.PI * 1.7); c.stroke();
    line([0.62, -0.38], [0.5, -0.62], [0.2, -0.3]);
  } else if (kind === 'merge') { line([-0.55, -0.4], [0, 0], [-0.55, 0.4]); line([0, 0], [0.6, 0]); }
  else if (kind === 'bolt') { c.beginPath(); c.moveTo(cx + r * 0.15, cy - r * 0.65); c.lineTo(cx - r * 0.4, cy + r * 0.1); c.lineTo(cx, cy + r * 0.1); c.lineTo(cx - r * 0.15, cy + r * 0.65); c.lineTo(cx + r * 0.4, cy - r * 0.1); c.lineTo(cx, cy - r * 0.1); c.closePath(); c.fill(); }
  else if (kind === 'mail') {
    rr(c, cx - r * 0.55, cy - r * 0.38, r * 1.1, r * 0.76, r * 0.1); c.stroke();
    line([-0.55, -0.38], [0, 0.05], [0.55, -0.38]);
  }
  c.restore();
}

const KIND_GLYPH: Record<Scene['kind'], GlyphKind> = {
  intro: 'form', start: 'start', form: 'form', auto: 'auto', decision: 'decision', parallel: 'parallel',
  merge: 'merge', end: 'end', exception: 'bolt', message: 'mail', enter: 'merge', leave: 'end', jump: 'loop', rule: 'decision', requirements: 'form',
};
type Tone = 'accent' | 'ok' | 'warn' | 'teal';
const KIND_TONE: Record<Scene['kind'], Tone> = {
  intro: 'accent', start: 'ok', form: 'accent', auto: 'teal', decision: 'warn', parallel: 'accent',
  merge: 'warn', end: 'ok', exception: 'warn', message: 'accent', enter: 'accent', leave: 'ok', jump: 'warn', rule: 'teal', requirements: 'accent',
};

export interface RendererInput {
  ctx: Ctx;
  width: number;
  height: number;
  geo: Geometry;
  lanes: { id: string; name: string }[];
  processName: string;
  scenario: Scenario;
  tr: Tr;
}

export function makeRenderer(input: RendererInput) {
  const { ctx, geo, lanes, processName, scenario, tr } = input;
  const k = input.height / LH;
  const { vb } = geo;
  const { scenes, total } = timeline(scenario);
  const sceneAccent = scenario.accent;
  const hex = ACCENT[sceneAccent];

  const fitS = Math.min(PANEL.w / vb.width, PANEL.h / vb.height);
  const focusS = fitS * 2.1;
  const clampCenter = (cx: number, cy: number, s: number): Pt => {
    const hw = PANEL.w / (2 * s);
    const hh = PANEL.h / (2 * s);
    return {
      x: vb.width <= 2 * hw ? vb.x + vb.width / 2 : Math.min(vb.x + vb.width - hw, Math.max(vb.x + hw, cx)),
      y: vb.height <= 2 * hh ? vb.y + vb.height / 2 : Math.min(vb.y + vb.height - hh, Math.max(vb.y + hh, cy)),
    };
  };
  const targetOf = (sc: Scene) => {
    const bs = sc.hl.filter((i) => geo.boxes[i]).map((i) => geo.boxes[i]);
    if (bs.length === 0) return { cx: vb.x + vb.width / 2, cy: vb.y + vb.height / 2, s: fitS };
    const x0 = Math.min(...bs.map((b) => b.x));
    const y0 = Math.min(...bs.map((b) => b.y));
    const x1 = Math.max(...bs.map((b) => b.x + b.width));
    const y1 = Math.max(...bs.map((b) => b.y + b.height));
    let s = focusS;
    // entering or leaving a subprocess shows all of it, not a zoom on its middle
    if (sc.kind === 'enter' || sc.kind === 'leave') s = Math.max(fitS, Math.min(focusS, PANEL.w / (x1 - x0 + 200), PANEL.h / (y1 - y0 + 200)));
    else if (bs.length > 1) s = Math.max(fitS, Math.min(focusS, PANEL.w / (x1 - x0 + 220), PANEL.h / (y1 - y0 + 220)));
    const c = clampCenter((x0 + x1) / 2, (y0 + y1) / 2, s);
    return { cx: c.x, cy: c.y, s };
  };
  const targets = scenes.map(targetOf);

  const polyLen = (p: Pt[]) => p.slice(1).reduce((a, q, i) => a + Math.hypot(q.x - p[i].x, q.y - p[i].y), 0);
  function pointAt(pts: Pt[], p: number): Pt {
    let d = polyLen(pts) * p;
    for (let i = 1; i < pts.length; i++) {
      const L = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      if (d <= L || i === pts.length - 1) {
        const u = L ? Math.min(1, d / L) : 0;
        return { x: lerp(pts[i - 1].x, pts[i].x, u), y: lerp(pts[i - 1].y, pts[i].y, u) };
      }
      d -= L;
    }
    return pts[pts.length - 1];
  }
  function strokePartial(c: Ctx, pts: Pt[], p: number) {
    if (p <= 0) return;
    let remain = polyLen(pts) * p;
    c.beginPath();
    c.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length && remain > 0; i++) {
      const L = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      if (remain >= L) {
        c.lineTo(pts[i].x, pts[i].y);
        remain -= L;
      } else {
        const u = remain / L;
        c.lineTo(lerp(pts[i - 1].x, pts[i].x, u), lerp(pts[i - 1].y, pts[i].y, u));
        remain = 0;
      }
    }
    c.stroke();
  }
  function shapePath(c: Ctx, b: Box, grow: number) {
    const x = b.x - grow;
    const y = b.y - grow;
    const w = b.width + grow * 2;
    const h = b.height + grow * 2;
    c.beginPath();
    if (b.type?.includes('Gateway')) {
      c.moveTo(x + w / 2, y); c.lineTo(x + w, y + h / 2); c.lineTo(x + w / 2, y + h); c.lineTo(x, y + h / 2); c.closePath();
    } else if (b.type?.includes('Event')) c.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    else c.roundRect(x, y, w, h, 14);
  }
  function envelope(c: Ctx, p: Pt, s: number, color: string, alpha: number) {
    c.save();
    c.globalAlpha = alpha;
    c.translate(p.x, p.y);
    c.scale(s, s);
    c.shadowColor = color; c.shadowBlur = 18 * k; c.fillStyle = '#fff';
    rr(c, -17, -12, 34, 24, 4); c.fill();
    c.shadowBlur = 0; c.strokeStyle = color; c.lineWidth = 3;
    rr(c, -17, -12, 34, 24, 4); c.stroke();
    c.beginPath(); c.moveTo(-17, -12); c.lineTo(0, 2); c.lineTo(17, -12); c.stroke();
    c.restore();
  }

  function drawDiagram(sc: TimedScene, local: number) {
    const to = targets[sc.i];
    const from = sc.i > 0 ? targets[sc.i - 1] : to;
    const kk = easeInOut(seg(local, 0, 1.1));
    const cam = { cx: lerp(from.cx, to.cx, kk), cy: lerp(from.cy, to.cy, kk), s: lerp(from.s, to.s, kk) };
    ctx.save();
    ctx.shadowColor = T.shadow; ctx.shadowBlur = 36 * k; ctx.shadowOffsetY = 14 * k; ctx.fillStyle = T.surface;
    rr(ctx, PANEL.x, PANEL.y, PANEL.w, PANEL.h, 28); ctx.fill();
    ctx.restore();
    ctx.save();
    rr(ctx, PANEL.x, PANEL.y, PANEL.w, PANEL.h, 28); ctx.clip();
    ctx.translate(PANEL.x + PANEL.w / 2 - cam.cx * cam.s, PANEL.y + PANEL.h / 2 - cam.cy * cam.s);
    ctx.scale(cam.s, cam.s);
    ctx.save();
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.translate(vb.x, vb.y); ctx.scale(1 / geo.scale, 1 / geo.scale);
    ctx.drawImage(geo.bitmap as unknown as CanvasImageSource, 0, 0);
    ctx.restore();
    const px = (n: number) => n / cam.s;
    const accent = ACCENT[sc.accent];
    // lanes: dim the ones not involved, tint the involved ones
    for (const l of lanes) {
      const b = geo.boxes[l.id];
      if (!b || sc.laneIds.length === 0) continue;
      if (!sc.laneIds.includes(l.id)) {
        ctx.fillStyle = 'rgba(244,246,251,0.62)'; ctx.fillRect(b.x, b.y, b.width, b.height);
      } else {
        ctx.fillStyle = 'rgba(79,70,229,0.05)'; ctx.fillRect(b.x, b.y, b.width, b.height);
        ctx.fillStyle = accent; ctx.fillRect(b.x, b.y, px(5), b.height);
      }
    }
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const arrow = (pts: Pt[], color: string) => {
      const a = pts[pts.length - 2];
      const b = pts[pts.length - 1];
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const s = px(13);
      ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x - Math.cos(ang - 0.45) * s, b.y - Math.sin(ang - 0.45) * s);
      ctx.lineTo(b.x - Math.cos(ang + 0.45) * s, b.y - Math.sin(ang + 0.45) * s);
      ctx.closePath(); ctx.fill();
    };
    const done = (ids: string[], color: string) => {
      for (const id of ids) {
        const pts = geo.flows[id];
        if (!pts || pts.length < 2) continue;
        ctx.strokeStyle = color; ctx.lineWidth = px(4.5); strokePartial(ctx, pts, 1); arrow(pts, color);
      }
    };
    done(sc.walkedFlow, T.ok);
    done(sc.altFlow, accent);
    const tint = (ids: string[], color: string, fill: string) => {
      for (const id of ids) {
        const b = geo.boxes[id];
        if (!b || b.type?.includes('Lane') || b.type?.includes('Participant')) continue;
        shapePath(ctx, b, px(3)); ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = color; ctx.lineWidth = px(3.5); ctx.stroke();
      }
    };
    tint(sc.walkedEl, T.ok, 'rgba(22,163,74,0.13)');
    tint(sc.altEl, accent, WASH[sc.accent]);
    // animated flows with one token each
    const tokens: Pt[] = [];
    for (const f of sc.flows) {
      const pts = geo.flows[f.id];
      if (!pts || pts.length < 2) continue;
      const p = easeInOut(seg(local, 0.1 + (f.delay ?? 0), 1.15 + (f.delay ?? 0)));
      ctx.strokeStyle = accent; ctx.lineWidth = px(4.5); strokePartial(ctx, pts, p);
      if (p >= 0.999) arrow(pts, accent);
      if (p > 0 && p < 1) tokens.push(pointAt(pts, p));
    }
    // the subprocess this scene sits in, the multi-instance badge and the link arc
    const kit = subKit;
    const frameBox = sc.frameId ? geo.boxes[sc.frameId] : undefined;
    if (frameBox && sc.frameName)
      drawSubprocessFrame(kit, frameBox, sc.kind === 'enter' || sc.kind === 'leave' ? sc.frameName : tr('video.r.inside', { name: sc.frameName }), px, accent, local);
    if (sc.jump && geo.boxes[sc.jump.from] && geo.boxes[sc.jump.to])
      drawJumpArc(kit, geo.boxes[sc.jump.from], geo.boxes[sc.jump.to], sc.jump.name, px, accent, local);
    const multiBox = sc.multi && sc.elId ? geo.boxes[sc.elId] : undefined;
    if (sc.multi && multiBox) drawMultiBadge(kit, multiBox, sc.multi.mode, px, accent, local);
    // the lit elements of this scene
    const appear = easeOut(seg(local, 0.7, 1.2));
    const pulse = 0.6 + 0.4 * Math.sin(local * 5.2);
    for (const id of sc.hl) {
      const b = geo.boxes[id];
      if (!b) continue;
      ctx.save();
      ctx.globalAlpha = appear; ctx.shadowColor = accent; ctx.shadowBlur = 22 * k;
      shapePath(ctx, b, px(7 + 2 * pulse)); ctx.strokeStyle = accent; ctx.lineWidth = px(4.5);
      if (sc.kind === 'merge') ctx.setLineDash([px(10), px(7)]);
      ctx.stroke();
      ctx.restore();
      shapePath(ctx, b, px(3)); ctx.fillStyle = `${accent}14`; ctx.fill();
    }
    for (const tp of tokens) {
      const fade = 1 - seg(local, 1.1, 1.3);
      if (fade <= 0) continue;
      ctx.save();
      ctx.globalAlpha = fade; ctx.shadowColor = accent; ctx.shadowBlur = 20 * k; ctx.fillStyle = accent;
      ctx.beginPath(); ctx.arc(tp.x, tp.y, px(10), 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0; ctx.strokeStyle = '#fff'; ctx.lineWidth = px(3); ctx.stroke();
      ctx.restore();
    }
    // message envelopes travelling on the dashed message flows
    for (const m of sc.msgOut) {
      const pts = geo.flows[m.flowId];
      if (!pts || pts.length < 2) continue;
      const delay = sc.kind === 'message' ? 0.6 : 1.5;
      const p = easeInOut(seg(local, delay, delay + 1.4));
      if (p > 0 && p < 1) envelope(ctx, pointAt(pts, p), (1 / cam.s) * 1.15, accent, 1);
      else if (p >= 1) envelope(ctx, pts[pts.length - 1], (1 / cam.s) * 1.15, accent, 1 - seg(local, delay + 1.6, delay + 2.1));
    }
    for (const m of sc.msgIn) {
      const pts = geo.flows[m.flowId];
      if (!pts || pts.length < 2) continue;
      const p = easeInOut(seg(local, 0.1, 1.5));
      if (p < 1) envelope(ctx, pointAt(pts, p), (1 / cam.s) * 1.15, accent, 1);
    }
    ctx.restore();
    // the role chip
    const names = sc.laneIds.map((id) => lanes.find((l) => l.id === id)?.name).filter(Boolean) as string[];
    const label = fit(names.length > 1 ? names.join(' · ') : (names[0] ?? ''), PANEL.w - 120, 22, 600);
    if (label) {
      ctx.save();
      ctx.font = `600 22px ${FONT}`;
      const w = ctx.measureText(label).width + 62;
      ctx.globalAlpha = easeOut(seg(local, 0.2, 0.6));
      ctx.fillStyle = 'rgba(255,255,255,0.94)'; ctx.shadowColor = T.shadow; ctx.shadowBlur = 14 * k; ctx.shadowOffsetY = 4 * k;
      rr(ctx, PANEL.x + 20, PANEL.y + 20, w, 48, 24); ctx.fill();
      ctx.shadowColor = 'transparent'; ctx.fillStyle = accent;
      ctx.beginPath(); ctx.arc(PANEL.x + 46, PANEL.y + 44, 16, 0, Math.PI * 2); ctx.fill();
      txt(ctx, initial(label), PANEL.x + 46, PANEL.y + 45, { px: 18, w: 700, c: '#fff', a: 'center', b: 'middle' });
      txt(ctx, label, PANEL.x + 72, PANEL.y + 45, { px: 22, w: 600, c: T.ink, b: 'middle' });
      ctx.restore();
    }
  }

  const subKit: Kit = {
    c: ctx, tr, k,
    colors: { ink: T.ink, ink2: T.ink2, muted: T.muted, line: T.line, ok: T.ok, okSoft: T.okSoft, warn: T.warn, warnSoft: T.warnSoft, fail: T.fail },
    rr, txt, fit, wrapLines, measure, seg, easeOut, easeOutBack, easeInOut,
  };

  function pill(c: Ctx, x: number, y: number, label: string, color: string, soft: string, px = 20) {
    const w = measure(label, px, 600) + 26;
    c.save();
    c.fillStyle = soft; rr(c, x, y, w, px + 16, (px + 16) / 2); c.fill();
    txt(c, label, x + 13, y + (px + 16) / 2, { px, w: 600, c: color, b: 'middle' });
    c.restore();
    return w;
  }
  const toneColor = (tone: Tone, accent: Accent): [string, string] =>
    tone === 'ok' ? [T.ok, T.okSoft] : tone === 'warn' ? [T.warn, T.warnSoft] : tone === 'teal' ? [T.teal, T.tealSoft] : [ACCENT[accent], SOFT[accent]];

  function fieldBlock(g: NonNullable<Scene['formFields']>[number], x: number, y: number, w: number, local: number, start: number, accent: string) {
    const al = easeOut(seg(local, start, start + 0.35));
    if (al <= 0) return;
    const fy = y + (1 - al) * 12;
    ctx.save();
    ctx.globalAlpha *= al;
    const yes = g.value === tr('video.yes');
    if (g.kind === 'boolean') {
      const on = easeInOut(seg(local, start + 0.45, start + 0.75));
      rr(ctx, x, fy + 36, 64, 36, 18); ctx.fillStyle = on > 0.5 && yes ? T.ok : '#CBD5E1'; ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x + 18 + (yes ? on : 0) * 28, fy + 54, 13, 0, Math.PI * 2); ctx.fill();
      txt(ctx, fit(g.label, w - 140, 21, 600), x + 78, fy + 55, { px: 21, w: 600, c: T.ink, b: 'middle' });
      txt(ctx, on > 0.5 ? g.value : tr('video.no'), x + w, fy + 55, { px: 20, w: 700, c: on > 0.5 && yes ? T.ok : T.muted, a: 'right', b: 'middle' });
    } else {
      txt(ctx, g.label, x, fy + 18, { px: 19, w: 600, c: T.ink2 });
      if (g.required) txt(ctx, '*', x + measure(g.label, 19, 600) + 6, fy + 19, { px: 21, w: 700, c: T.fail });
      const instant = ['display', 'select', 'file', 'checklist', 'radio'].includes(g.kind);
      const shown = instant ? (local < start + 0.35 ? '' : g.value) : typed(g.value || '', local, start + 0.3, start + 0.95);
      const typing = local > start + 0.3 && local < start + 0.95 && !instant;
      rr(ctx, x, fy + 30, w, 56, 12); ctx.fillStyle = g.kind === 'display' ? '#F1F5F9' : '#F8FAFC'; ctx.fill();
      ctx.strokeStyle = typing ? accent : T.line; ctx.lineWidth = typing ? 3 : 2;
      if (g.kind === 'file') ctx.setLineDash([8, 6]);
      ctx.stroke(); ctx.setLineDash([]);
      let tx = x + 16;
      if (g.kind === 'file') { ctx.fillStyle = T.muted; rr(ctx, tx, fy + 44, 22, 28, 4); ctx.fill(); tx += 34; }
      const s = fit(shown, w - (tx - x) - 44, 22);
      txt(ctx, s, tx, fy + 59, { px: 22, c: g.kind === 'display' ? T.muted : T.ink, b: 'middle' });
      if (typing && Math.floor(local * 4) % 2 === 0) { ctx.fillStyle = accent; ctx.fillRect(tx + 2 + measure(s, 22), fy + 44, 2.5, 28); }
      if (g.kind === 'select') {
        ctx.strokeStyle = T.muted; ctx.lineWidth = 3; ctx.beginPath();
        ctx.moveTo(x + w - 38, fy + 52); ctx.lineTo(x + w - 29, fy + 62); ctx.lineTo(x + w - 20, fy + 52); ctx.stroke();
      }
      if (g.kind === 'date') {
        const cx = x + w - 36;
        const cy = fy + 47;
        ctx.strokeStyle = T.muted; ctx.lineWidth = 2.5; rr(ctx, cx, cy, 22, 20, 4); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx, cy + 6); ctx.lineTo(cx + 22, cy + 6); ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawCard(sc: TimedScene, local: number) {
    const a = easeOut(seg(local, 0.05, 0.55));
    const accent = ACCENT[sc.accent];
    let [tc, ts] = toneColor(KIND_TONE[sc.kind], sc.accent);
    if (sc.kind === 'end') [tc, ts] = sc.outcome === 'fail' ? [T.fail, T.failSoft] : [T.ok, T.okSoft];
    ctx.save();
    ctx.translate((1 - a) * 46, 0);
    ctx.globalAlpha = a;
    ctx.shadowColor = T.shadow; ctx.shadowBlur = 36 * k; ctx.shadowOffsetY = 14 * k; ctx.fillStyle = T.surface;
    rr(ctx, CARD.x, CARD.y, CARD.w, CARD.h, 28); ctx.fill();
    ctx.shadowColor = 'transparent';
    const pad = 40;
    const ix = CARD.x + pad;
    const iw = CARD.w - pad * 2;
    ctx.fillStyle = ts; rr(ctx, ix, CARD.y + 34, 64, 64, 18); ctx.fill();
    const g: GlyphKind =
      sc.kind === 'end' ? (sc.outcome === 'fail' ? 'cross' : 'end') : sc.kind === 'merge' ? (sc.mergeMode === 'loopback' ? 'loop' : 'merge') : KIND_GLYPH[sc.kind];
    glyph(ctx, g, ix + 32, CARD.y + 66, 28, tc);
    pill(ctx, ix + 82, CARD.y + 36, fit(sc.kindLabel, iw - 90, 19, 600), tc, ts, 19);
    const sub = sc.kind === 'intro' ? tr('video.r.roles', { n: lanes.length }) : (lanes.find((l) => l.id === sc.laneId)?.name ?? '');
    txt(ctx, fit(sub, iw - 90, 20), ix + 82, CARD.y + 90, { px: 20, c: T.muted });
    const tAll = wrapLines(sc.title, iw, 34, 700);
    const tl = tAll.slice(0, 2);
    if (tAll.length > 2) tl[1] = fit(`${tl[1]} ${tAll[2]}`, iw, 34, 700);
    tl.forEach((l, i) => txt(ctx, l, ix, CARD.y + 148 + i * 42, { px: 34, w: 700, c: T.ink }));
    let y = CARD.y + 148 + tl.length * 42 + 6;
    if (sc.chips.length && sc.kind !== 'intro') {
      let cx = ix;
      const base = y + 6;
      sc.chips.forEach((c, i) => {
        const al = easeOut(seg(local, 0.5 + i * 0.12, 0.9 + i * 0.12));
        const lab = `${c.k}: ${c.v}`;
        const w = measure(lab, 17, 600) + 24;
        let shown = lab;
        let cw = w;
        const room = ix + iw - cx;
        if (w > room) {
          // a chip that does not fit is shortened while it still has room, never dropped for a long value
          if (room < 90) return;
          shown = fit(lab, room - 24, 17, 600);
          cw = measure(shown, 17, 600) + 24;
        }
        ctx.save();
        ctx.globalAlpha *= al; ctx.fillStyle = '#F1F5F9'; rr(ctx, cx, base, cw, 32, 16); ctx.fill();
        txt(ctx, shown, cx + 12, base + 17, { px: 17, w: 600, c: T.ink2, b: 'middle' });
        ctx.restore();
        cx += cw + 8;
      });
      y += 44;
    }
    ctx.beginPath(); ctx.moveTo(ix, y + 6); ctx.lineTo(ix + iw, y + 6); ctx.strokeStyle = T.line; ctx.lineWidth = 2; ctx.stroke();
    const by = y + 22;
    const L = local;

    if (sc.kind === 'intro') {
      wrapLines(sc.description ?? '', iw, 23).slice(0, 3).forEach((l, i) =>
        txt(ctx, l, ix, by + 26 + i * 33, { px: 23, c: T.ink2, alpha: easeOut(seg(L, 0.5 + i * 0.1, 1.0 + i * 0.1)) }));
      const cy = by + 150;
      if (lanes.length > 0) txt(ctx, tr('video.r.rolesTitle'), ix, cy - 14, { px: 19, w: 600, c: T.muted });
      // roles are placed first; the ones that would run into the outcome box (or the card bottom) become "+n"
      const limitY = (sc.outcomeText ? CARD.y + CARD.h - 130 : CARD.y + CARD.h - pad + 10) - 8;
      const pills: { name: string; w: number; x: number; y: number; i: number }[] = [];
      let px0 = ix;
      let py0 = cy;
      const place = (name: string, w: number, i: number) => {
        if (px0 + w > ix + iw && px0 > ix) { px0 = ix; py0 += 70; }
        const p = { name, w, x: px0, y: py0, i };
        px0 += w + 12;
        return p;
      };
      for (const [i, l] of lanes.entries()) {
        const name = fit(l.name || '·', iw - 80, 21, 600);
        const p = place(name, measure(name, 21, 600) + 76, i);
        if (p.y + 84 > limitY) break;
        pills.push(p);
      }
      let hidden = lanes.length - pills.length;
      let more: (typeof pills)[number] | null = null;
      if (hidden > 0) {
        // the "+n" pill needs a slot too: drop trailing role pills until it fits
        for (;;) {
          const moreLabel = tr('video.r.more', { n: hidden });
          const last = pills[pills.length - 1];
          px0 = last ? last.x + last.w + 12 : ix;
          py0 = last ? last.y : cy;
          more = place(moreLabel, measure(moreLabel, 21, 600) + 40, -1);
          if (more.y + 84 <= limitY || pills.length === 0) break;
          pills.pop();
          hidden++;
        }
      }
      for (const p of pills) {
        const s = easeOutBack(seg(L, 1.0 + p.i * 0.2, 1.4 + p.i * 0.2));
        if (s <= 0) continue;
        ctx.save();
        ctx.translate(p.x + p.w / 2, p.y + 42); ctx.scale(s, s);
        ctx.fillStyle = SOFT[sc.accent]; rr(ctx, -p.w / 2, -26, p.w, 52, 26); ctx.fill();
        ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(-p.w / 2 + 28, 0, 18, 0, Math.PI * 2); ctx.fill();
        txt(ctx, initial(p.name), -p.w / 2 + 28, 1, { px: 18, w: 700, c: '#fff', a: 'center', b: 'middle' });
        txt(ctx, p.name, -p.w / 2 + 54, 1, { px: 21, w: 600, c: accent, b: 'middle' });
        ctx.restore();
      }
      if (more) {
        const m = more;
        const s = easeOutBack(seg(L, 1.0 + pills.length * 0.2, 1.4 + pills.length * 0.2));
        if (s > 0) {
          ctx.save();
          ctx.translate(m.x + m.w / 2, m.y + 42); ctx.scale(s, s);
          ctx.fillStyle = '#E2E8F0'; rr(ctx, -m.w / 2, -26, m.w, 52, 26); ctx.fill();
          txt(ctx, m.name, 0, 1, { px: 21, w: 600, c: T.muted, a: 'center', b: 'middle' });
          ctx.restore();
        }
      }
      if (sc.outcomeText) {
        const oy = CARD.y + CARD.h - 130;
        const al = easeOut(seg(L, 2.0, 2.6));
        ctx.save();
        ctx.globalAlpha *= al; rr(ctx, ix, oy, iw, 78, 16); ctx.fillStyle = SOFT[sc.accent]; ctx.fill();
        txt(ctx, tr('video.r.outcome'), ix + 20, oy + 26, { px: 17, w: 600, c: T.muted });
        txt(ctx, fit(sc.outcomeText, iw - 40, 25, 700), ix + 20, oy + 54, { px: 25, w: 700, c: accent });
        ctx.restore();
      }
    } else if (sc.kind === 'start') {
      sc.msgIn.forEach((m) => {
        const al = easeOut(seg(L, 1.3, 1.8));
        ctx.save();
        ctx.globalAlpha *= al; rr(ctx, ix, by + 10, iw, 84, 16); ctx.fillStyle = '#F8FAFC'; ctx.fill();
        ctx.strokeStyle = T.line; ctx.lineWidth = 2; ctx.stroke();
        glyph(ctx, 'mail', ix + 44, by + 52, 30, accent);
        txt(ctx, tr('video.r.msgIn'), ix + 90, by + 36, { px: 17, w: 600, c: T.muted });
        txt(ctx, fit(tr('video.chip.msgFrom', { name: m.name, from: m.peer }), iw - 110, 24, 600), ix + 90, by + 68, { px: 24, w: 600, c: T.ink });
        ctx.restore();
      });
    } else if (sc.kind === 'form') {
      const fields = sc.formFields ?? [];
      // two short fields share a row; the rows get the height that is left, else the last ones are left out
      const rows: { f: FieldView; nxt?: FieldView; i: number }[] = [];
      for (let i = 0; i < fields.length; ) {
        const nxt = fields[i + 1];
        const pair = fields[i].kind !== 'textarea' && !!nxt && nxt.kind !== 'textarea';
        rows.push({ f: fields[i], nxt: pair ? nxt : undefined, i });
        i += pair ? 2 : 1;
      }
      const lay = fitRows(rows.length, CARD.y + CARD.h - pad + 10 - (by + 4), 108, 94, 44, (sc.moreFields ?? 0) > 0);
      let fy = by + 4;
      for (const r of rows.slice(0, lay.rows)) {
        const colW = r.nxt ? (iw - 16) / 2 : iw;
        fieldBlock(r.f, ix, fy, colW, L, FORM_START + r.i * FORM_STEP, accent);
        if (r.nxt) fieldBlock(r.nxt, ix + colW + 16, fy, colW, L, FORM_START + (r.i + 1) * FORM_STEP, accent);
        fy += lay.pitch;
      }
      const shownFields = rows.slice(0, lay.rows).reduce((n, r) => n + (r.nxt ? 2 : 1), 0);
      const moreFields = (sc.moreFields ?? 0) + fields.length - shownFields;
      if (moreFields > 0) {
        const al = easeOut(seg(L, FORM_START + fields.length * FORM_STEP, FORM_START + 0.5 + fields.length * FORM_STEP));
        ctx.save();
        ctx.globalAlpha *= al;
        pill(ctx, ix, fy + 2, tr('video.r.moreFields', { n: moreFields }), T.muted, '#E2E8F0', 18);
        ctx.restore();
      }
    } else if (sc.kind === 'decision') {
      const reason = wrapLines(sc.reasonText ?? '', iw, 22).slice(0, 3);
      const all = sc.branches ?? [];
      // the card has room for what is left under the title; the chosen branch is always one of the rows
      const capped = visibleBranches(all, sc.chosen, MAX_BRANCHES);
      const top = by + 40;
      const lay = fitRows(capped.length, CARD.y + CARD.h - pad + 10 - top - (reason.length ? 26 + reason.length * 30 : 0), 126, 96, 40);
      const list = visibleBranches(capped, sc.chosen, lay.rows);
      const ch = lay.pitch - 14;
      const squeeze = clamp01((ch - 78) / 34) * 8;
      txt(ctx, tr('video.r.branches'), ix, by + 20, { px: 19, w: 600, c: T.muted, alpha: easeOut(seg(L, 0.5, 0.9)) });
      const reveal = easeOut(seg(L, 2.1, 2.6));
      list.forEach((b, i) => {
        const al = easeOut(seg(L, 0.8 + i * 0.2, 1.2 + i * 0.2));
        if (al <= 0) return;
        const yy = top + i * lay.pitch + (1 - al) * 14;
        const chosen = b.flowId === sc.chosen;
        ctx.save();
        ctx.globalAlpha *= al * (chosen ? 1 : lerp(1, 0.38, reveal));
        const hot = chosen && reveal > 0;
        ctx.fillStyle = hot ? SOFT[sc.accent] : '#F8FAFC'; rr(ctx, ix, yy, iw, ch, 18); ctx.fill();
        ctx.strokeStyle = hot ? accent : T.line; ctx.lineWidth = hot ? 4 : 2; ctx.stroke();
        pill(ctx, ix + 20, yy + 8 + squeeze, fit(b.label || tr('video.r.branch'), iw - 140, 21, 600), hot ? accent : T.primary, hot ? '#fff' : T.primarySoft, 21);
        txt(ctx, fit(tr('video.r.toTarget', { name: b.targetName }), iw - 120, 25, 600), ix + 20, yy + ch - 24 - squeeze, { px: 25, w: 600, c: T.ink, b: 'middle' });
        if (hot) {
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(ix + iw - 44, yy + ch / 2, 21 * easeOutBack(reveal), 0, Math.PI * 2); ctx.fill();
          glyph(ctx, 'check', ix + iw - 44, yy + ch / 2, 29 * reveal, '#fff');
        }
        ctx.restore();
      });
      let by2 = top + list.length * lay.pitch + 26;
      const moreBranches = all.length - list.length;
      if (moreBranches > 0) {
        ctx.save();
        ctx.globalAlpha *= easeOut(seg(L, 0.8 + list.length * 0.2, 1.3 + list.length * 0.2));
        pill(ctx, ix, by2 - 22, tr('video.r.more', { n: moreBranches }), T.muted, '#E2E8F0', 18);
        ctx.restore();
        by2 += 40;
      }
      reason.forEach((l, i) => txt(ctx, l, ix, by2 + i * 30, { px: 22, w: 500, c: T.ink2, alpha: easeOut(seg(L, 2.7, 3.2)) }));
    } else if (sc.kind === 'auto' || sc.kind === 'exception') {
      const p = easeInOut(seg(L, 1.0, 2.2));
      wrapLines(sc.subtitle ?? '', iw, 22).slice(0, 2).forEach((l, i) =>
        txt(ctx, l, ix, by + 24 + i * 30, { px: 22, c: T.ink2, alpha: easeOut(seg(L, 0.5, 0.9)) }));
      if (sc.kind === 'auto') {
        const py = by + 78;
        rr(ctx, ix, py, iw, 24, 12); ctx.fillStyle = '#E2E8F0'; ctx.fill();
        ctx.save();
        rr(ctx, ix, py, Math.max(24, iw * p), 24, 12); ctx.fillStyle = p >= 1 ? T.ok : T.teal; ctx.fill();
        ctx.restore();
        txt(ctx, p >= 1 ? tr('video.r.done') : `${Math.round(p * 100)}%`, ix, py + 60, { px: 22, w: 700, c: p >= 1 ? T.ok : T.teal });
      }
      sc.msgOut.slice(0, 1).forEach((m) => {
        const al = easeOut(seg(L, 2.9, 3.4));
        ctx.save();
        ctx.globalAlpha *= al; rr(ctx, ix, by + 190, iw, 84, 16); ctx.fillStyle = SOFT[sc.accent]; ctx.fill();
        glyph(ctx, 'mail', ix + 44, by + 232, 30, accent);
        txt(ctx, fit(tr('video.r.msgOut', { to: m.peer }), iw - 110, 17, 600), ix + 90, by + 216, { px: 17, w: 600, c: T.muted });
        txt(ctx, fit(m.name, iw - 110, 25, 700), ix + 90, by + 248, { px: 25, w: 700, c: T.ink });
        ctx.restore();
      });
    } else if (sc.kind === 'message') {
      const al = easeOut(seg(L, 0.5, 1.0));
      wrapLines(sc.subtitle ?? '', iw, 25).slice(0, 3).forEach((l, i) => txt(ctx, l, ix, by + 30 + i * 36, { px: 25, c: T.ink2, alpha: al }));
      const ba = easeOutBack(seg(L, 1.6, 2.1));
      if (ba > 0) {
        ctx.save();
        ctx.translate(ix + iw / 2, by + 220); ctx.scale(ba, ba);
        rr(ctx, -250, -50, 500, 100, 24); ctx.fillStyle = SOFT[sc.accent]; ctx.fill();
        glyph(ctx, 'mail', -190, 0, 34, accent);
        txt(ctx, fit(sc.title, 340, 26, 700), -140, 1, { px: 26, w: 700, c: accent, b: 'middle' });
        ctx.restore();
      }
    } else if (sc.kind === 'parallel') {
      const all = sc.tracks ?? [];
      const start = by + 6;
      // the rows share the height under the title; what does not fit is told as "+n more", above the join pill
      const lay = fitRows(all.length, CARD.y + CARD.h - pad + 10 - start - 62, 138, 96, 40, (sc.moreTracks ?? 0) > 0);
      const tracks = all.slice(0, lay.rows);
      const rowH = lay.pitch - 10;
      const tight = clamp01((rowH - 86) / 42);
      tracks.forEach((t, i) => {
        const al = easeOut(seg(L, 0.7 + i * 0.15, 1.1 + i * 0.15));
        if (al <= 0) return;
        const yy = start + i * lay.pitch + (1 - al) * 12;
        const p = easeInOut(seg(L, t.at, t.at + t.dur));
        const barY = yy + rowH - 14 - tight * 20;
        ctx.save();
        ctx.globalAlpha *= al; rr(ctx, ix, yy, iw, rowH, 16); ctx.fillStyle = '#F8FAFC'; ctx.fill();
        ctx.strokeStyle = p >= 1 ? T.ok : T.line; ctx.lineWidth = 2; ctx.stroke();
        pill(ctx, ix + 16, yy + 8 + tight * 6, fit(t.laneName || tr('video.r.branch'), iw - 60, 18, 600), accent, SOFT[sc.accent], 18);
        txt(ctx, fit(t.names.join('  >  '), iw - 100, 21, 600), ix + 16, yy + 57 + (rowH - 86) / 3, { px: 21, w: 600, c: T.ink, b: 'middle' });
        rr(ctx, ix + 16, barY, iw - 90, 12, 6); ctx.fillStyle = '#E2E8F0'; ctx.fill();
        rr(ctx, ix + 16, barY, Math.max(12, (iw - 90) * p), 12, 6); ctx.fillStyle = p >= 1 ? T.ok : accent; ctx.fill();
        if (p >= 1) {
          const s = easeOutBack(seg(L, t.at + t.dur, t.at + t.dur + 0.3));
          ctx.fillStyle = T.ok; ctx.beginPath(); ctx.arc(ix + iw - 32, yy + rowH - 28, 16 * s, 0, Math.PI * 2); ctx.fill();
          glyph(ctx, 'check', ix + iw - 32, yy + rowH - 28, 22 * s, '#fff');
        }
        ctx.restore();
      });
      let endY = start + tracks.length * lay.pitch;
      const moreTracks = all.length - tracks.length + (sc.moreTracks ?? 0);
      if (moreTracks > 0) {
        ctx.save();
        ctx.globalAlpha *= easeOut(seg(L, 0.7 + tracks.length * 0.15, 1.2 + tracks.length * 0.15));
        pill(ctx, ix, endY - 4, tr('video.r.more', { n: moreTracks }), T.muted, '#E2E8F0', 18);
        ctx.restore();
        endY += 40;
      }
      const allDone = Math.max(0, ...tracks.map((t) => t.at + t.dur));
      const ja = easeOutBack(seg(L, allDone + 0.2, allDone + 0.7));
      if (ja > 0) {
        ctx.save();
        ctx.translate(ix + iw / 2, endY + 36); ctx.scale(ja, ja);
        rr(ctx, -210, -26, 420, 52, 26); ctx.fillStyle = T.okSoft; ctx.fill();
        txt(ctx, fit(tr('video.r.allDone'), 380, 22, 700), 0, 1, { px: 22, w: 700, c: T.ok, a: 'center', b: 'middle' });
        ctx.restore();
      }
    } else if (sc.kind === 'merge') {
      const al = easeOut(seg(L, 0.6, 1.1));
      wrapLines(sc.subtitle ?? '', iw, 25).slice(0, 4).forEach((l, i) => txt(ctx, l, ix, by + 30 + i * 36, { px: 25, c: T.ink2, alpha: al }));
      const ba = easeOutBack(seg(L, 1.4, 1.9));
      if (ba > 0) {
        ctx.save();
        ctx.translate(ix + iw / 2, by + 260); ctx.scale(ba, ba);
        rr(ctx, -250, -34, 500, 68, 34); ctx.fillStyle = SOFT[sc.accent]; ctx.fill();
        txt(ctx, fit(`${sc.mergeMode === 'loopback' ? '↺' : '→'}  ${sc.targetName ?? ''}`, 460, 26, 700), 0, 1, { px: 26, w: 700, c: accent, a: 'center', b: 'middle' });
        ctx.restore();
      }
    } else if (drawSubCard(subKit, sc, ix, by, iw, accent, SOFT[sc.accent], L, CARD.y + CARD.h - pad + 10)) {
      // enter, leave and jump are drawn in renderer.sub.ts
    } else if (sc.kind === 'end') {
      const al = easeOut(seg(L, 0.6, 1.1));
      const fail = sc.outcome === 'fail';
      txt(ctx, tr(fail ? 'video.r.endFail' : 'video.r.endOk'), ix, by + 30, { px: 25, c: T.ink2, alpha: al });
      if (sc.terminate) txt(ctx, tr('video.r.terminate'), ix, by + 68, { px: 21, c: T.muted, alpha: al });
      const ba = easeOutBack(seg(L, 1.3, 1.8));
      if (ba > 0) {
        ctx.save();
        ctx.translate(ix + iw / 2, by + 190); ctx.scale(ba, ba);
        rr(ctx, -170, -34, 340, 68, 34); ctx.fillStyle = fail ? T.failSoft : T.okSoft; ctx.fill();
        txt(ctx, tr(fail ? 'video.r.notPassed' : 'video.r.success'), 0, 1, { px: 27, w: 700, c: fail ? T.fail : T.ok, a: 'center', b: 'middle' });
        ctx.restore();
      }
    }
    ctx.restore();
  }

  function topBar(sc: TimedScene, local: number) {
    ctx.fillStyle = T.primary; rr(ctx, 64, 40, 44, 44, 12); ctx.fill();
    glyph(ctx, 'decision', 86, 62, 30, '#fff');
    const name = fit(processName, 560, 30, 700);
    txt(ctx, name, 124, 63, { px: 30, w: 700, c: T.ink, b: 'middle' });
    const processEnd = 124 + measure(name, 30, 700);
    const label = fit(scenario.group === 'main' ? tr('video.scenario.main') : (scenario.question ?? scenario.title), 640, 21, 700);
    const w = measure(label, 21, 700) + 34;
    ctx.fillStyle = SOFT[sceneAccent]; rr(ctx, 1856 - w, 38, w, 48, 24); ctx.fill();
    txt(ctx, label, 1856 - w / 2, 63, { px: 21, w: 700, c: hex, a: 'center', b: 'middle' });
    const pos = sc.pos;
    if (pos.i > 0) {
      const n = pos.n;
      const x1 = 1856 - w - 40;
      const stepText = tr('video.r.step', { i: pos.i, n });
      // the dots give way to the process name and the step text when the name is long
      const x0 = Math.max(x1 - Math.min(560, 56 * (n - 1)), processEnd + 24 + measure(stepText, 20, 600) + 22);
      txt(ctx, stepText, x0 - 22, 63, { px: 20, w: 600, c: T.muted, a: 'right', b: 'middle' });
      const gap = n > 1 ? Math.max(0, (x1 - x0) / (n - 1)) : 0;
      const dots = gap >= 14;
      ctx.lineCap = 'round'; ctx.strokeStyle = '#D5DCEB'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(x0, 62); ctx.lineTo(x1, 62); ctx.stroke();
      const idx = pos.i - 1;
      if (idx > 0) {
        ctx.strokeStyle = T.ok; ctx.beginPath(); ctx.moveTo(x0, 62);
        ctx.lineTo(x0 + gap * (idx - 1 + easeInOut(seg(local, 0.1, 1.1))), 62); ctx.stroke();
      }
      const accent = ACCENT[sc.accent];
      for (let i = 0; i < n; i++) {
        if (!dots && i !== idx) continue;
        const x = x0 + gap * i;
        const dn = i < idx;
        const cur = i === idx;
        ctx.beginPath(); ctx.arc(x, 62, cur ? 12 : 8, 0, Math.PI * 2);
        ctx.fillStyle = dn ? T.ok : cur ? accent : '#fff'; ctx.fill();
        ctx.strokeStyle = dn ? T.ok : cur ? accent : '#C3CCE0'; ctx.lineWidth = 3; ctx.stroke();
      }
    }
  }

  function drawCaption(sc: TimedScene, local: number) {
    const a = easeOut(seg(local, 0.4, 0.8)) * (1 - seg(local, sc.dur - 0.4, sc.dur - 0.05));
    if (a <= 0 || !sc.caption) return;
    const all = wrapLines(sc.caption, 1500, 30, 600);
    const lines = all.slice(0, 3);
    // Cut lines end in an ellipsis; the cut word is dropped from the reveal count below.
    if (all.length > 3) lines[2] = fit(`${lines[2]} ${all[3]}`, 1500, 30, 600);
    const words = lines.reduce((n, l) => n + l.split(' ').length, 0);
    const step = Math.min(0.06, Math.max(0.015, (sc.dur - 1.6 - 0.5) / words));
    const lh = 44;
    const bw = Math.min(1500, Math.max(...lines.map((l) => measure(l, 30, 600)))) + 72;
    const bh = lines.length * lh + 28;
    const x = (LW - bw) / 2;
    const y = 884 + (1 - a) * 14;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(255,255,255,0.96)'; ctx.shadowColor = T.shadow; ctx.shadowBlur = 24 * k; ctx.shadowOffsetY = 8 * k;
    rr(ctx, x, y, bw, bh, 22); ctx.fill();
    ctx.shadowColor = 'transparent'; ctx.fillStyle = ACCENT[sc.accent];
    rr(ctx, x, y + 14, 6, bh - 28, 3); ctx.fill();
    let wi = 0;
    lines.forEach((l, li) => {
      let cx = x + 36;
      for (const w of l.split(' ')) {
        const wa = easeOut(seg(local, 0.5 + wi * step, 0.5 + wi * step + 0.3));
        const ww = txt(ctx, w, cx, y + 14 + lh * li + lh / 2, { px: 30, w: 600, c: T.ink, b: 'middle', alpha: wa });
        cx += ww + measure(' ', 30, 600);
        wi++;
      }
    });
    ctx.restore();
  }

  let dotPattern: CanvasPattern | null = null;

  function background(t: number) {
    const g = ctx.createLinearGradient(0, 0, LW, LH);
    g.addColorStop(0, T.bg0); g.addColorStop(1, T.bg1);
    ctx.fillStyle = g; ctx.fillRect(0, 0, LW, LH);
    const blob = (x: number, y: number, r: number, c: string) => {
      const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, c); rg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = rg; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    };
    blob(300 + Math.sin(t * 0.25) * 60, 980, 520, 'rgba(79,70,229,0.10)');
    blob(1700 + Math.cos(t * 0.22) * 60, 160, 480, 'rgba(14,116,144,0.09)');
    if (!dotPattern) {
      const size = Math.max(1, Math.round(48 * k));
      const tile = document.createElement('canvas');
      tile.width = size;
      tile.height = size;
      const tc = tile.getContext('2d')!;
      tc.scale(size / 48, size / 48);
      tc.fillStyle = 'rgba(100,116,139,0.10)';
      tc.fillRect(0, 0, 2, 2);
      dotPattern = ctx.createPattern(tile, 'repeat');
      // the tile is already at output scale, so undo the scale of the context
      dotPattern?.setTransform(new DOMMatrix().scale(48 / size));
    }
    if (dotPattern) {
      ctx.save();
      ctx.translate(40, 40);
      ctx.fillStyle = dotPattern;
      ctx.fillRect(0, 0, LW - 40, LH - 40);
      ctx.restore();
    }
  }

  const sceneAt = (t: number) => {
    for (let i = scenes.length - 1; i >= 0; i--) if (t >= scenes[i].t0) return scenes[i];
    return scenes[0];
  };

  /** Paints the frame at `tm` seconds. */
  function drawFrame(tm: number) {
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.globalAlpha = 1;
    const tt = Math.min(tm, total - 0.001);
    const sc = sceneAt(tt);
    const local = tt - sc.t0;
    background(tt);
    topBar(sc, local);
    drawDiagram(sc, local);
    drawCard(sc, local);
    drawCaption(sc, local);
    const fade = seg(tm, total - 0.5, total);
    if (fade > 0) { ctx.fillStyle = `rgba(244,246,251,${fade})`; ctx.fillRect(0, 0, LW, LH); }
  }
  return { drawFrame, total };
}
