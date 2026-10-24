// No `/// <reference lib="webworker" />`: it conflicts with the app's DOM lib.
type WorkerScope = {
  onmessage: ((event: MessageEvent<{ xml: string }>) => void) | null;
  postMessage(message: unknown): void;
};

const scope = self as unknown as WorkerScope;

scope.onmessage = async (event) => {
  try {
    // @ts-expect-error - bpmn-auto-layout 2.0 ships no type declarations
    const { layoutProcess } = await import('bpmn-auto-layout');
    const result = await layoutProcess(event.data.xml);
    const warnings = (result.warnings ?? []).map((w: { message?: string } | string) =>
      typeof w === 'string' ? w : (w.message ?? String(w)),
    );
    scope.postMessage({ ok: true, xml: result.xml, warnings });
  } catch (err) {
    scope.postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
