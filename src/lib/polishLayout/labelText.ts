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

function measure(text: string, fontPx = FONT_PX): number {
  let units = 0;
  for (const ch of text.replace(/\s+$/, '')) {
    const code = ch.codePointAt(0) ?? 0;
    units += code >= 32 && code <= 126 ? ARIAL[code - 32] : code >= 0x2e80 ? 1000 : 556;
  }
  return (units * fontPx) / 1000;
}

// diagram-js cuts a too-long line at a character count that is scaled by the width ratio, then
// at a space or hyphen, so a line can come out shorter than the box. With no space or hyphen in
// reach it cuts the word itself (`cut`).
function shorten(line: string, width: number, maxWidth: number): { text: string; cut: boolean } {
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
  const text = kept.join('');
  return text ? { text, cut: false } : { text: line.slice(0, Math.max(Math.round(limit - 1), 1)), cut: true };
}

interface Layout {
  lines: number;
  width: number;
  cut: boolean;
}

function layout(text: string, maxWidth: number, fontPx = FONT_PX): Layout {
  const queue = text.split(/­?\r?\n/);
  let lines = 0;
  let width = 0;
  let cut = false;
  for (let steps = 0; queue.length > 0 && steps < MAX_STEPS; steps++) {
    const original = queue.shift() ?? '';
    let fit = original;
    let size = fit ? measure(fit, fontPx) : 0;
    while (!(fit === ' ' || fit === '' || size < Math.round(maxWidth) || fit.length < 2) && steps++ < MAX_STEPS) {
      const next = shorten(fit, size, maxWidth);
      fit = next.text;
      cut ||= next.cut;
      size = fit ? measure(fit, fontPx) : 0;
    }
    if (fit.length < original.length) queue.unshift(original.slice(fit.length).trim());
    lines += 1;
    width = Math.max(width, size);
  }
  return { lines, width, cut };
}

export interface LabelSize {
  width: number;
  height: number;
}

// bpmn-js wraps a label at its DI width (at least 90 px), makes the box as wide as the widest line,
// then draws the text again inside that box, where it can wrap once more.
function drawn(text: string, diWidth: number): LabelSize & { lines: number; cut: boolean } {
  const first = layout(text, Math.max(diWidth, WRAP_PX));
  const width = Math.max(Math.ceil(first.width), 1);
  const second = layout(text, width);
  const lines = Math.max(first.lines, second.lines);
  return { width, height: Math.ceil(lines * LINE_PX), lines, cut: first.cut || second.cut };
}

// The label box bpmn-js makes for a label with this DI width. `height` is what is really drawn.
export function labelSize(text: string, diWidth = WRAP_PX): LabelSize {
  const { width, height } = drawn(text, diWidth);
  return { width, height };
}

// True when bpmn-js draws the label with a word cut in two ("Applicatio" / "n received").
export const labelBreaksWord = (text: string, diWidth: number) => drawn(text, diWidth).cut;

const WIDER = [100, 110, 120, 130, 140, 150, 160];

// A box bpmn-js keeps as it is when it reads it back: wrapping at the drawn width again gives the
// same box. The width never grows, so this settles.
function settled(text: string, wrap: number): ReturnType<typeof drawn> {
  let size = drawn(text, wrap);
  for (let i = 0; i < 20; i++) {
    const again = drawn(text, size.width);
    if (sameDrawn(again, size)) break;
    size = again;
  }
  return size;
}

// The boxes a label can take, best first. A wider DI box makes bpmn-js wrap later, so a label can
// trade width for lines. Only boxes that bpmn-js keeps as they are when it reads them back and that
// draw no word cut in two make the list: one or two lines (at the narrowest width) first, then
// fewer lines, then narrower. A word wider than every box gets a box of its own width. Never empty.
export function labelSizes(text: string): LabelSize[] {
  const longest = Math.max(0, ...text.split(/\s+/).map((word) => measure(word)));
  const wraps = [WRAP_PX, ...WIDER, Math.ceil(longest) + 2];
  const options = wraps
    .map((wrap) => settled(text, wrap))
    .filter((size) => !size.cut)
    .sort((a, b) => Math.max(a.lines, 2) - Math.max(b.lines, 2) || a.width - b.width);
  const sizes = options.filter((size, i) => options.findIndex((o) => sameDrawn(o, size)) === i);
  return sizes.length > 0 ? sizes.map(({ width, height }) => ({ width, height })) : [labelSize(text)];
}

const sameDrawn = (a: LabelSize, b: LabelSize) => a.width === b.width && a.height === b.height;

// A task's name is drawn inside the task (bpmn-js renderEmbeddedLabel): 12 px, line height 1.2,
// 7 px padding left and right, centred vertically. The type icon of a user, service, send ...
// task takes the top left corner down to about y = 26, and the first line's glyphs start about
// 2 px below its line box, so text clears the icon when it starts at or below that.
const TASK_FONT_PX = 12;
const TASK_LINE_PX = TASK_FONT_PX * 1.2;
const TASK_PADDING = 7;
const ICON_BOTTOM = 26;
const GLYPH_TOP = 2.2;
const ICON_TASKS = new Set([
  'bpmn:UserTask',
  'bpmn:ServiceTask',
  'bpmn:SendTask',
  'bpmn:ReceiveTask',
  'bpmn:ManualTask',
  'bpmn:BusinessRuleTask',
  'bpmn:ScriptTask',
]);

export function taskTextLines(text: string, width: number): { lines: number; cut: boolean } {
  const { lines, cut } = layout(text, width - 2 * TASK_PADDING, TASK_FONT_PX);
  return { lines, cut };
}

// True when bpmn-js draws `text` in a task of this type and size with no word cut in two, inside
// the task, and below the type icon.
export function taskTextFits(type: string, text: string, width: number, height: number): boolean {
  const { lines, cut } = taskTextLines(text, width);
  const top = (height - lines * TASK_LINE_PX) / 2;
  return !cut && top >= 0 && (!ICON_TASKS.has(type) || top + GLYPH_TOP >= ICON_BOTTOM);
}
