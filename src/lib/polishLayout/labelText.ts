// How bpmn-js sizes and draws an external label (diagram-js util/Text + bpmn-js TextRenderer), so
// layout can reserve the room it will really take. Arial 11 px, line height 1.2, wrap at 90 px.
// Widths are Arial's advance widths per 1000 em for ASCII 32..126, which Helvetica and Liberation
// Sans share; other characters are estimated (full width for CJK and emoji, 0.556 em otherwise).

const ARIAL = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556,
  556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278,
  500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469,
  556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500,
  278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const FONT_PX = 11;
const LINE_PX = FONT_PX * 1.2;
const WRAP_PX = 90;
const MAX_STEPS = 500;

function measure(text: string): number {
  let units = 0;
  for (const ch of text.replace(/\s+$/, '')) {
    const code = ch.codePointAt(0) ?? 0;
    units += code >= 32 && code <= 126 ? ARIAL[code - 32] : code >= 0x2e80 ? 1000 : 556;
  }
  return (units * FONT_PX) / 1000;
}

// diagram-js cuts a too-long line at a character count that is scaled by the width ratio, then
// at a space or hyphen, so a line can come out shorter than the box.
function shorten(line: string, width: number, maxWidth: number): string {
  const limit = Math.max(line.length * (maxWidth / width), 1);
  const kept: string[] = [];
  let length = 0;
  for (const part of line.split(/(\s|-|­)/g)) {
    if (part && part.length + length < limit) {
      kept.push(part);
      length += part.length;
      continue;
    }
    if (part === '-' || part === '­') kept.pop();
    break;
  }
  return kept.join('') || line.slice(0, Math.max(Math.round(limit - 1), 1));
}

function layout(text: string, maxWidth: number): { lines: number; width: number } {
  const queue = text.split(/­?\r?\n/);
  let lines = 0;
  let width = 0;
  for (let steps = 0; queue.length > 0 && steps < MAX_STEPS; steps++) {
    const original = queue.shift() ?? '';
    let fit = original;
    let size = fit ? measure(fit) : 0;
    while (!(fit === ' ' || fit === '' || size < Math.round(maxWidth) || fit.length < 2) && steps++ < MAX_STEPS) {
      fit = shorten(fit, size, maxWidth);
      size = fit ? measure(fit) : 0;
    }
    if (fit.length < original.length) queue.unshift(original.slice(fit.length).trim());
    lines += 1;
    width = Math.max(width, size);
  }
  return { lines, width };
}

// The label box bpmn-js makes: as wide as its widest line (at most 90 px), then drawn again inside
// that box, where the text can wrap one more time. `height` is what is really drawn.
export function labelSize(text: string): { width: number; height: number } {
  const first = layout(text, WRAP_PX);
  const width = Math.max(Math.ceil(first.width), 1);
  const drawn = layout(text, width);
  return { width, height: Math.ceil(Math.max(first.lines, drawn.lines) * LINE_PX) };
}
