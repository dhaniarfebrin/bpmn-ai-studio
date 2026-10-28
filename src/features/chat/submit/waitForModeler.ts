const MODELER_POLL_MS = 50;
const MODELER_WAIT_MS = 10_000;

// The canvas is lazy: a prompt sent right after load must wait for it.
export async function waitForModelerOrAbort<T>(get: () => T | null, signal: AbortSignal): Promise<T | null> {
  for (let waited = 0; !get() && !signal.aborted && waited < MODELER_WAIT_MS; waited += MODELER_POLL_MS) {
    await new Promise((resolve) => setTimeout(resolve, MODELER_POLL_MS));
  }
  return get();
}
