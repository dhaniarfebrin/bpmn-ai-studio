import type { RequirementsView, RuleView, Scene, Tr } from '@/lib/video/types';
import type { Box, Pt } from './geometry';

/**
 * Drawing for the scene kinds added after the first release: subprocess frames and enter/leave cards, link
 * jumps and the multi-instance badge. They take a `Kit` of the drawing helpers of `renderer.ts` instead of
 * importing it, so the two files never import each other.
 */

type Ctx = CanvasRenderingContext2D;

export interface Kit {
  c: Ctx;
  tr: Tr;
  /** Output scale (height / 1080): canvas shadows ignore the context transform, so they scale by it. */
  k: number;
  colors: {
    ink: string;
    ink2: string;
    muted: string;
    line: string;
    ok: string;
    okSoft: string;
    warn: string;
    warnSoft: string;
    fail: string;
  };
  rr: (c: Ctx, x: number, y: number, w: number, h: number, r: number) => void;
  txt: (
    c: Ctx,
    s: string,
    x: number,
    y: number,
    o?: {
      px?: number;
      w?: number;
      c?: string;
      a?: CanvasTextAlign;
      b?: CanvasTextBaseline;
      alpha?: number;
    }
  ) => number;
  fit: (s: string, maxW: number, px: number, weight?: number) => string;
  wrapLines: (s: string, maxW: number, px: number, weight?: number) => string[];
  measure: (s: string, px: number, weight?: number) => number;
  seg: (t: number, a: number, b: number) => number;
  easeOut: (k: number) => number;
  easeOutBack: (k: number) => number;
  easeInOut: (k: number) => number;
}

/** Kinds this file draws the card body of. */
export const SUB_CARD_KINDS: ReadonlySet<Scene['kind']> = new Set<Scene['kind']>([
  'enter',
  'leave',
  'jump',
  'rule',
  'requirements',
]);

/** A dashed frame around the subprocess a scene sits in, with its name above the top left corner. */
export function drawSubprocessFrame(
  kit: Kit,
  b: Box,
  label: string,
  px: (n: number) => number,
  accent: string,
  local: number
) {
  const { c } = kit;
  const a = kit.easeOut(kit.seg(local, 0.2, 0.8));
  if (a <= 0) return;
  c.save();
  c.globalAlpha = a;
  c.strokeStyle = accent;
  c.lineWidth = px(3);
  c.setLineDash([px(14), px(9)]);
  const g = px(10);
  c.beginPath();
  c.roundRect(b.x - g, b.y - g, b.width + g * 2, b.height + g * 2, px(18));
  c.stroke();
  c.setLineDash([]);
  const size = px(20);
  c.font = `700 ${size}px system-ui, sans-serif`;
  const text = label;
  const w = c.measureText(text).width + px(24);
  const h = px(34);
  c.fillStyle = accent;
  c.beginPath();
  c.roundRect(b.x - g, b.y - g - h, w, h, px(10));
  c.fill();
  c.fillStyle = '#fff';
  c.textBaseline = 'middle';
  c.fillText(text, b.x - g + px(12), b.y - g - h / 2 + px(1));
  c.restore();
}

/** The BPMN marker of a multi-instance task (three bars, upright for parallel, flat for sequential) as a badge under it. */
export function drawMultiBadge(
  kit: Kit,
  b: Box,
  mode: 'parallel' | 'sequential',
  px: (n: number) => number,
  accent: string,
  local: number
) {
  const { c } = kit;
  const a = kit.easeOutBack(kit.seg(local, 0.9, 1.4));
  if (a <= 0) return;
  const w = px(64);
  const h = px(46);
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height + px(34);
  c.save();
  c.translate(cx, cy);
  c.scale(a, a);
  c.fillStyle = '#fff';
  c.strokeStyle = accent;
  c.lineWidth = px(3);
  c.beginPath();
  c.roundRect(-w / 2, -h / 2, w, h, px(12));
  c.fill();
  c.stroke();
  c.fillStyle = accent;
  for (let i = -1; i <= 1; i++) {
    if (mode === 'parallel') c.fillRect(i * px(16) - px(3), -px(14), px(6), px(28));
    else c.fillRect(-px(15), i * px(11) - px(3), px(30), px(6));
  }
  c.restore();
}

/** An arc from the link throw event to its catch event with a token on it and the link name at the top. */
export function drawJumpArc(
  kit: Kit,
  from: Box,
  to: Box,
  name: string,
  px: (n: number) => number,
  accent: string,
  local: number
) {
  const { c } = kit;
  const a: Pt = { x: from.x + from.width / 2, y: from.y };
  const e: Pt = { x: to.x + to.width / 2, y: to.y };
  const mid: Pt = {
    x: (a.x + e.x) / 2,
    y: Math.min(a.y, e.y) - Math.max(px(90), Math.abs(a.x - e.x) * 0.25),
  };
  const p = kit.easeInOut(kit.seg(local, 0.6, 2.0));
  if (p <= 0) return;
  const at = (t: number): Pt => ({
    x: (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * mid.x + t * t * e.x,
    y: (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * mid.y + t * t * e.y,
  });
  c.save();
  c.strokeStyle = accent;
  c.lineWidth = px(4);
  c.setLineDash([px(12), px(8)]);
  c.beginPath();
  c.moveTo(a.x, a.y);
  for (let i = 1; i <= 32; i++) {
    const t = (i / 32) * p;
    const q = at(t);
    c.lineTo(q.x, q.y);
  }
  c.stroke();
  c.setLineDash([]);
  const head = at(p);
  if (p >= 0.999) {
    const q = at(0.96);
    const ang = Math.atan2(head.y - q.y, head.x - q.x);
    const s = px(14);
    c.fillStyle = accent;
    c.beginPath();
    c.moveTo(head.x, head.y);
    c.lineTo(head.x - Math.cos(ang - 0.45) * s, head.y - Math.sin(ang - 0.45) * s);
    c.lineTo(head.x - Math.cos(ang + 0.45) * s, head.y - Math.sin(ang + 0.45) * s);
    c.closePath();
    c.fill();
  } else {
    c.fillStyle = accent;
    c.shadowColor = accent;
    c.shadowBlur = 16 * kit.k;
    c.beginPath();
    c.arc(head.x, head.y, px(10), 0, Math.PI * 2);
    c.fill();
  }
  c.shadowBlur = 0;
  const top = at(0.5);
  const size = px(20);
  c.font = `700 ${size}px system-ui, sans-serif`;
  const w = c.measureText(name).width + px(24);
  c.globalAlpha = kit.easeOut(kit.seg(local, 1.0, 1.5));
  c.fillStyle = '#fff';
  c.beginPath();
  c.roundRect(top.x - w / 2, top.y - px(50), w, px(32), px(16));
  c.fill();
  c.strokeStyle = accent;
  c.lineWidth = px(2);
  c.stroke();
  c.fillStyle = accent;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(name, top.x, top.y - px(33));
  c.restore();
}

/** Body of the card for enter, leave, jump, rule and requirements scenes. Returns false for a kind this file does not draw. */
export function drawSubCard(
  kit: Kit,
  sc: Scene,
  ix: number,
  by: number,
  iw: number,
  accent: string,
  soft: string,
  local: number,
  bottom: number
): boolean {
  const { c, tr, colors } = kit;
  if (!SUB_CARD_KINDS.has(sc.kind)) return false;
  if (sc.kind === 'rule' && sc.rule)
    return drawRuleBody(kit, sc, sc.rule, ix, by, iw, accent, soft, local, bottom);
  if (sc.kind === 'requirements' && sc.req)
    return drawRequirementsBody(kit, sc, sc.req, ix, by, iw, accent, soft, local);
  const al = kit.easeOut(kit.seg(local, 0.6, 1.1));
  kit
    .wrapLines(sc.subtitle ?? '', iw, 25)
    .slice(0, 4)
    .forEach((l, i) => kit.txt(c, l, ix, by + 30 + i * 36, { px: 25, c: colors.ink2, alpha: al }));

  const ba = kit.easeOutBack(kit.seg(local, 1.4, 1.9));
  if (ba <= 0) return true;
  c.save();
  c.translate(ix + iw / 2, by + 270);
  c.scale(ba, ba);
  if (sc.kind === 'enter') {
    const n = Math.min(sc.innerCount ?? 0, 6);
    c.setLineDash([10, 7]);
    kit.rr(c, -iw / 2, -70, iw, 140, 22);
    c.strokeStyle = accent;
    c.lineWidth = 3;
    c.stroke();
    c.setLineDash([]);
    c.fillStyle = accent;
    const gap = n > 1 ? Math.min(64, (iw - 120) / (n - 1)) : 0;
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * gap;
      if (i > 0) {
        c.fillRect(x - gap + 10, -2, gap - 20, 4);
      }
      c.beginPath();
      c.arc(x, 0, 11, 0, Math.PI * 2);
      c.fill();
    }
    kit.txt(c, kit.fit(tr('video.r.steps', { n: sc.innerCount ?? 0 }), iw - 40, 21, 700), 0, 100, {
      px: 21,
      w: 700,
      c: accent,
      a: 'center',
      b: 'middle',
    });
    if (sc.interrupting !== undefined)
      kit.txt(
        c,
        kit.fit(tr(sc.interrupting ? 'video.r.interrupts' : 'video.r.alongside'), iw - 40, 21, 700),
        0,
        140,
        { px: 21, w: 700, c: sc.interrupting ? colors.fail : colors.ok, a: 'center', b: 'middle' }
      );
  } else if (sc.kind === 'leave') {
    kit.rr(c, -170, -34, 340, 68, 34);
    c.fillStyle = colors.okSoft;
    c.fill();
    kit.txt(c, tr('video.r.done'), 0, 1, {
      px: 27,
      w: 700,
      c: colors.ok,
      a: 'center',
      b: 'middle',
    });
  } else if (sc.jump) {
    kit.rr(c, -iw / 2, -38, iw, 76, 38);
    c.fillStyle = soft;
    c.fill();
    kit.txt(c, kit.fit(`↷  ${sc.jump.name}`, iw - 50, 26, 700), 0, 1, {
      px: 26,
      w: 700,
      c: accent,
      a: 'center',
      b: 'middle',
    });
  }
  c.restore();
  return true;
}

/** The sample inputs of a decision table, the row that matches and what it gives. */
function drawRuleBody(
  kit: Kit,
  sc: Scene,
  rule: RuleView,
  ix: number,
  by: number,
  iw: number,
  accent: string,
  soft: string,
  local: number,
  bottom: number
): true {
  const { c, tr, colors } = kit;
  const rowH = 44;
  kit
    .wrapLines(sc.subtitle ?? '', iw, 22)
    .slice(0, 2)
    .forEach((l, i) =>
      kit.txt(c, l, ix, by + 24 + i * 30, {
        px: 22,
        c: colors.ink2,
        alpha: kit.easeOut(kit.seg(local, 0.5, 0.9)),
      })
    );
  kit.txt(c, tr('video.r.sample'), ix, by + 100, {
    px: 18,
    w: 600,
    c: colors.muted,
    alpha: kit.easeOut(kit.seg(local, 0.7, 1.1)),
  });
  // rows fit what is left under the title, at least one input and one output; what is left out is told in the foot line
  const pitch = rowH + 6;
  let nIn = Math.min(3, rule.inputs.length);
  let nOut = Math.min(2, rule.outputs.length);
  while (nIn + nOut > 2 && by + 118 + (nIn + nOut) * pitch + 80 > bottom) {
    if (nIn > 1 && nIn >= nOut) nIn--;
    else if (nOut > 1) nOut--;
    else break;
  }
  const inputs = rule.inputs.slice(0, nIn);
  const outputs = rule.outputs.slice(0, nOut);
  const leftOut = rule.inputs.length - nIn + (rule.outputs.length - nOut);
  const hit = kit.easeOut(kit.seg(local, 2.0, 2.5));
  inputs.forEach((row, i) => {
    const a = kit.easeOut(kit.seg(local, 0.9 + i * 0.25, 1.3 + i * 0.25));
    if (a <= 0) return;
    const y = by + 118 + i * (rowH + 6) + (1 - a) * 10;
    c.save();
    c.globalAlpha *= a;
    kit.rr(c, ix, y, iw, rowH, 12);
    c.fillStyle = '#F8FAFC';
    c.fill();
    c.strokeStyle = colors.line;
    c.lineWidth = 2;
    c.stroke();
    kit.txt(c, kit.fit(row.label, iw * 0.34, 19, 600), ix + 14, y + rowH / 2, {
      px: 19,
      w: 600,
      c: colors.ink2,
      b: 'middle',
    });
    kit.txt(c, kit.fit(row.sample, iw * 0.22, 21, 700), ix + iw * 0.4, y + rowH / 2, {
      px: 21,
      w: 700,
      c: colors.ink,
      b: 'middle',
    });
    kit.txt(
      c,
      kit.fit(`${rule.matched ? '=' : '~'} ${row.entry}`, iw * 0.3, 19, 600),
      ix + iw - 14,
      y + rowH / 2,
      {
        px: 19,
        w: 600,
        c: hit > 0.5 && rule.matched ? colors.ok : colors.muted,
        a: 'right',
        b: 'middle',
      }
    );
    c.restore();
  });
  const thenY = by + 118 + inputs.length * (rowH + 6) + 14;
  const ta = kit.easeOut(kit.seg(local, 2.1, 2.6));
  c.save();
  c.globalAlpha *= ta;
  kit.txt(c, tr('video.r.then'), ix, thenY + 12, { px: 18, w: 700, c: accent });
  outputs.forEach((row, i) => {
    const y = thenY + 26 + i * (rowH + 6);
    kit.rr(c, ix, y, iw, rowH, 12);
    c.fillStyle = soft;
    c.fill();
    kit.txt(c, kit.fit(row.label, iw * 0.34, 19, 600), ix + 14, y + rowH / 2, {
      px: 19,
      w: 600,
      c: colors.ink2,
      b: 'middle',
    });
    kit.txt(c, kit.fit(row.value || '-', iw * 0.56, 22, 700), ix + iw - 14, y + rowH / 2, {
      px: 22,
      w: 700,
      c: accent,
      a: 'right',
      b: 'middle',
    });
  });
  const footBase = rule.matched
    ? tr('video.r.rowOf', { i: rule.index, n: rule.total })
    : tr('video.r.noMatch');
  const foot = leftOut > 0 ? `${footBase} · ${tr('video.r.more', { n: leftOut })}` : footBase;
  kit.txt(c, kit.fit(foot, iw, 19, 600), ix, thenY + 26 + outputs.length * (rowH + 6) + 14, {
    px: 19,
    w: 600,
    c: rule.matched ? colors.ok : colors.warn,
    b: 'middle',
  });
  c.restore();
  return true;
}

/** The counts per kind of the requirements document, or the top items of one section with the open ones flagged. */
function drawRequirementsBody(
  kit: Kit,
  sc: Scene,
  req: RequirementsView,
  ix: number,
  by: number,
  iw: number,
  accent: string,
  soft: string,
  local: number
): true {
  const { c, tr, colors } = kit;
  if (!req.section) {
    kit.txt(c, kit.fit(sc.subtitle ?? '', iw, 22), ix, by + 24, {
      px: 22,
      c: colors.ink2,
      alpha: kit.easeOut(kit.seg(local, 0.5, 0.9)),
    });
    const rows = req.counts.slice(0, 10);
    const max = Math.max(1, ...rows.map((r) => r.n));
    rows.forEach((row, i) => {
      const a = kit.easeOut(kit.seg(local, 0.8 + i * 0.12, 1.2 + i * 0.12));
      if (a <= 0) return;
      const y = by + 52 + i * 36;
      const barX = ix + iw * 0.38;
      const barW = iw * 0.5;
      c.save();
      c.globalAlpha *= a;
      kit.txt(c, kit.fit(tr(`video.req.kind.${row.kind}`), iw * 0.36, 19, 600), ix, y + 14, {
        px: 19,
        w: 600,
        c: colors.ink2,
        b: 'middle',
      });
      kit.rr(c, barX, y + 4, barW, 20, 10);
      c.fillStyle = '#E2E8F0';
      c.fill();
      kit.rr(c, barX, y + 4, Math.max(20, ((barW * row.n) / max) * a), 20, 10);
      c.fillStyle = accent;
      c.fill();
      kit.txt(c, String(row.n), ix + iw, y + 14, {
        px: 20,
        w: 700,
        c: colors.ink,
        a: 'right',
        b: 'middle',
      });
      c.restore();
    });
    return true;
  }
  const { items, more } = req.section;
  kit.txt(c, kit.fit(sc.subtitle ?? '', iw, 21, 700), ix, by + 22, {
    px: 21,
    w: 700,
    c: colors.muted,
    alpha: kit.easeOut(kit.seg(local, 0.5, 0.9)),
  });
  const rowH = 90;
  items.forEach((item, i) => {
    const a = kit.easeOut(kit.seg(local, 0.8 + i * 0.4, 1.2 + i * 0.4));
    if (a <= 0) return;
    const y = by + 44 + i * (rowH + 8) + (1 - a) * 12;
    c.save();
    c.globalAlpha *= a;
    kit.rr(c, ix, y, iw, rowH, 14);
    c.fillStyle = item.confirm ? colors.warnSoft : '#F8FAFC';
    c.fill();
    c.strokeStyle = item.confirm ? colors.warn : colors.line;
    c.lineWidth = 2;
    c.stroke();
    if (item.id) {
      const w = kit.measure(item.id, 17, 700) + 20;
      kit.rr(c, ix + 14, y + 10, w, 26, 13);
      c.fillStyle = soft;
      c.fill();
      kit.txt(c, item.id, ix + 24, y + 23, { px: 17, w: 700, c: accent, b: 'middle' });
    }
    if (item.confirm)
      kit.txt(c, tr('video.r.confirm'), ix + iw - 14, y + 23, {
        px: 17,
        w: 700,
        c: colors.warn,
        a: 'right',
        b: 'middle',
      });
    const lines = [...kit.wrapLines(item.text, iw - 28, 19)];
    // a third line means the text is longer than the card shows: the second line ends with an ellipsis
    if (lines.length > 2) lines[1] = kit.fit(lines.slice(1).join(' '), iw - 28, 19);
    lines
      .slice(0, 2)
      .forEach((l, k) =>
        kit.txt(c, l, ix + 14, y + 50 + k * 26, { px: 19, c: colors.ink, b: 'middle' })
      );
    c.restore();
  });
  if (more > 0)
    kit.txt(c, tr('video.r.more', { n: more }), ix, by + 44 + items.length * (rowH + 8) + 14, {
      px: 19,
      w: 600,
      c: colors.muted,
      b: 'middle',
      alpha: kit.easeOut(kit.seg(local, 0.8 + items.length * 0.4, 1.4 + items.length * 0.4)),
    });
  return true;
}
