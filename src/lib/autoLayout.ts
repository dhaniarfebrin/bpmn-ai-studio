import { fitBlackBoxPools } from './blackBoxLayout';
import { polishLayout } from './polishLayout';
import { restoreParticipantOrder } from './restoreParticipantOrder';

export type AutoLayoutResult =
  | { ok: true; xml: string; warnings: string[] }
  | { ok: false; error: string };

const DEFAULT_TIMEOUT_MS = 5000;

// The library stacks pools by message-flow score; put them back in declared order here so that
// everything downstream (validation, import) sees the order the graph declares. The labels and
// gateway branches are then polished, and a black-box pool (no process) is widened to the width of
// the other pools.
export async function autoLayoutXml(
  xml: string,
  opts: { timeoutMs?: number } = {},
): Promise<AutoLayoutResult> {
  // bpmn-auto-layout rejects a collaboration without a process. Black boxes only is valid, and the
  // renderer already stacks those bands in declared order, so there is nothing to lay out.
  if (!/<bpmn:process[\s>]/.test(xml)) return { ok: true, xml, warnings: [] };
  const result = await layoutXml(xml, opts);
  if (!result.ok) return result;
  const ordered = await restoreParticipantOrder(result.xml);
  return { ...result, xml: await fitBlackBoxPools(await polishLayout(ordered)) };
}

function layoutXml(xml: string, opts: { timeoutMs?: number }): Promise<AutoLayoutResult> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    return layoutInline(xml);
  }

  return new Promise<AutoLayoutResult>((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./layout.worker.ts', import.meta.url), { type: 'module' });
    } catch (err) {
      resolve({ ok: false, error: err instanceof Error ? err.message : String(err) });
      return;
    }

    let done = false;
    const finish = (result: AutoLayoutResult) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      worker.terminate();
      resolve(result);
    };

    const timer = setTimeout(
      () => finish({ ok: false, error: `Layout timed out after ${timeoutMs}ms` }),
      timeoutMs,
    );

    worker.onmessage = (event: MessageEvent<AutoLayoutResult>) => finish(event.data);
    worker.onerror = (event) => finish({ ok: false, error: event.message || 'Layout worker failed' });

    worker.postMessage({ xml });
  });
}

async function layoutInline(xml: string): Promise<AutoLayoutResult> {
  try {
    // Dynamic import keeps bpmn-auto-layout out of the main bundle; only worker/Node paths need it.
    // @ts-expect-error - bpmn-auto-layout 2.0 ships no type declarations
    const { layoutProcess } = await import('bpmn-auto-layout');
    const result = await layoutProcess(xml);
    const warnings = (result.warnings ?? []).map((w: { message?: string } | string) =>
      typeof w === 'string' ? w : (w.message ?? String(w)),
    );
    return { ok: true, xml: result.xml, warnings };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
