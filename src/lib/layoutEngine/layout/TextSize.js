// Fork addition (not upstream): shape and label sizes from the text, measured the way bpmn-js
// wraps it (the app's text model in polishLayout/labelText.ts).
import { is } from '../di/DiUtil.js';
import { labelSizes, taskTextFits } from '../../polishLayout/labelText.ts';

const range = (from, to, step) => Array.from({ length: (to - from) / step + 1 }, (_, i) => from + i * step);

// Sizes to try after the default 100 x 80, best first. Taller first, up to five lines: the column
// keeps its width, so the shapes around stay where they were and so do their flows (a wider task
// widens its whole column and shifts the other shapes in it, which can re-route flows). Then wider,
// and last both, for a word wider than the task or a very long name.
const SIZES = [
  ...range(90, 120, 10).map(height => [ 100, height ]),
  ...range(120, 160, 20).map(width => [ width, 80 ]),
  ...range(160, 300, 20).flatMap(width => range(90, 200, 10).map(height => [ width, height ]))
];

// The first size at which bpmn-js draws the activity's name with no word cut in two, inside the
// shape and below its type icon. Null when the default size fits or nothing does (the default
// size is then kept).
export function activityTextSize(element, size) {
  const text = (element.name || '').trim();

  if (!is(element, 'bpmn:Activity') || !text) {
    return null;
  }

  const fits = ([ width, height ]) => taskTextFits(element.$type, text, width, height);

  if (fits([ size.width, size.height ])) {
    return null;
  }

  const found = SIZES.find(fits);

  return found ? { width: found[0], height: found[1] } : null;
}

// The engine sizes the same labels on every placement pass, so sizes are kept per text.
const labelCache = new Map();

// The label box bpmn-js keeps for this text, with no word cut in two: the first choice of the
// app's label polish, so the polish has nothing to change where the engine's spot is free.
export function externalLabelTextSize(text) {
  if (!labelCache.has(text)) {
    if (labelCache.size > 1000) {
      labelCache.clear();
    }

    labelCache.set(text, labelSizes(text)[0]);
  }

  return { ...labelCache.get(text) };
}
