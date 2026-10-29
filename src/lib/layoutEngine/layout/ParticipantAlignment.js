// Fork addition (F3, not upstream): every participant, black boxes included, gets one left edge
// and one width, the span of all participants, and its lanes stretch with it. Upstream sized each
// pool to its own content, so the pools staggered, and black boxes could share a row.
import { is } from '../di/DiUtil.js';

// True when a participant changed.
export function alignParticipantBounds(participants, participantShapes, participantLayouts) {
  const rects = participants.map(participant => participantShapes.get(participant));
  const x = Math.min(...rects.map(rect => rect.x));
  const right = Math.max(...rects.map(rect => rect.x + rect.width));
  let changed = false;

  for (const participant of participants) {
    const rect = participantShapes.get(participant);

    if (rect.x === x && rect.width === right - x) {
      continue;
    }

    // Lanes keep their header offset from the pool's left edge and end at its right edge.
    for (const [ element, lane ] of participantLayouts.get(participant)?.shapes || []) {
      if (is(element, 'bpmn:Lane')) {
        lane.x += x - rect.x;
        lane.width = right - lane.x;
      }
    }

    rect.x = x;
    rect.width = right - x;
    changed = true;
  }

  return changed;
}
