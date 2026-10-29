import { BpmnModdle, type ModdleElement } from 'bpmn-moddle';
import { fitBlackBoxPools } from './blackBoxLayout';
import { polishLayout } from './polishLayout';
import { restoreParticipantOrder } from './restoreParticipantOrder';

export type AutoLayoutResult =
  | { ok: true; xml: string; warnings: string[] }
  | { ok: false; error: string };

const DEFAULT_TIMEOUT_MS = 5000;
const ROUTING_FAILED = /No legal orthogonal route could be found without crossing a shape \((.+)\)\.$/;
const LIFT_ID = 'AutoLayout_Lift_';
const LIFT_TAG = new RegExp(`\\s*<bpmn:escalationEventDefinition id="${LIFT_ID}\\d+"\\s*/>`, 'g');
const MAX_LIFTS = 3;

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
  let result = await layoutXml(xml, opts);
  // The library docks a flow into (or out of) the bottom middle of a step, which is where it also
  // puts the step's boundary events, and then finds no route. It puts escalation boundary events
  // on top instead, so those boundary events are marked as escalations for the layout only.
  let input = xml;
  for (let i = 0; i < MAX_LIFTS && !result.ok; i++) {
    const flowId = ROUTING_FAILED.exec(result.error)?.[1];
    const lifted = flowId ? await liftBoundaryEvents(input, flowId) : null;
    if (!lifted) break;
    input = lifted;
    result = await layoutXml(input, opts);
    if (result.ok) result = { ...result, xml: result.xml.replace(LIFT_TAG, '') };
  }
  if (!result.ok) return result;
  const ordered = await restoreParticipantOrder(result.xml);
  return { ...result, xml: await fitBlackBoxPools(await polishLayout(ordered)) };
}

type Moddle = BpmnModdle & {
  create(type: string, attrs: object): ModdleElement;
  toXML(element: ModdleElement, options: { format: boolean }): Promise<{ xml: string }>;
};
const list = (el: ModdleElement | undefined, key: string): ModdleElement[] => {
  const value = el?.[key];
  return Array.isArray(value) ? (value as ModdleElement[]) : [];
};

// Marks every bottom boundary event on either end of `flowId` as an escalation, so the library
// puts it on top of its step. Null when there is none to move.
async function liftBoundaryEvents(xml: string, flowId: string): Promise<string | null> {
  try {
    const moddle = new BpmnModdle() as Moddle;
    const { rootElement: defs } = await moddle.fromXML(xml);
    const all: ModdleElement[] = [];
    const walk = (els: ModdleElement[]) => {
      for (const el of els) {
        all.push(el);
        walk(list(el, 'flowElements'));
      }
    };
    walk(list(defs, 'rootElements').flatMap((root) => list(root, 'flowElements')));
    const flow = all.find((el) => el.id === flowId);
    const ends = [flow?.sourceRef, flow?.targetRef];
    const bottom = all.filter(
      (el) =>
        el.$type === 'bpmn:BoundaryEvent' &&
        ends.includes(el.attachedToRef) &&
        !list(el, 'eventDefinitions').some((d) => d.$type === 'bpmn:EscalationEventDefinition'),
    );
    if (bottom.length === 0) return null;
    let n = (xml.match(new RegExp(LIFT_ID, 'g')) ?? []).length;
    for (const event of bottom) {
      event.eventDefinitions = [
        ...list(event, 'eventDefinitions'),
        moddle.create('bpmn:EscalationEventDefinition', { id: `${LIFT_ID}${(n += 1)}` }),
      ];
    }
    return (await moddle.toXML(defs, { format: true })).xml;
  } catch {
    return null;
  }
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
