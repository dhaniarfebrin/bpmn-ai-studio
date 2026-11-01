// Holds what an apply posts to the chat (the reply, the completion notice) until the diagram has been drawn,
// so the reply appears after the drawing, not before it. Actions run in the order they came in.
export function createReplyGate() {
  let holding = false;
  let queue: Array<() => void> = [];
  return {
    hold: () => {
      holding = true;
    },
    // Runs `action` now, or after release() while the gate holds.
    run: (action: () => void) => {
      if (holding) queue.push(action);
      else action();
    },
    // Opens the gate and runs what it held. Safe to call at any time, also twice.
    release: () => {
      holding = false;
      const held = queue;
      queue = [];
      for (const action of held) action();
    },
  };
}
