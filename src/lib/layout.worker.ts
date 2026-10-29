// No `/// <reference lib="webworker" />`: it conflicts with the app's DOM lib.
type WorkerScope = {
  onmessage: ((event: MessageEvent<{ xml: string }>) => void) | null;
  postMessage(message: unknown): void;
};

const scope = self as unknown as WorkerScope;

scope.onmessage = async (event) => {
  try {
    const { layoutProcess } = await import('./layoutEngine/index.js');
    const result = await layoutProcess(event.data.xml);
    const warnings = (result.warnings ?? []).map((w: { message?: string } | string) =>
      typeof w === 'string' ? w : (w.message ?? String(w)),
    );
    scope.postMessage({ ok: true, xml: result.xml, warnings });
  } catch (err) {
    scope.postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
