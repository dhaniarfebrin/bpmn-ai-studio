export type BpmnValidation = { ok: boolean; warnings: string[] };

// Callback-style per contract; bpmn-moddle 10 actually returns a promise,
// so the wrapper settles on whichever form the passed moddle uses.
export type ModdleLike = {
  fromXML(
    xml: string,
    cb: (err: Error | null, defs?: unknown) => void,
  ): void | Promise<unknown>;
};

type ModdleElement = {
  $type?: string;
  $attrs?: Record<string, unknown>;
  id?: string;
  sourceRef?: unknown;
  targetRef?: unknown;
  flowElements?: unknown;
  messageFlows?: unknown;
  rootElements?: unknown;
};

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
const isThenable = (v: unknown): v is Promise<unknown> =>
  isObject(v) && typeof v.then === 'function';

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void };

// ES2023 lib lacks the typing; node >= 20.12 provides it at runtime.
const promiseCtor = Promise as unknown as {
  withResolvers: <T>() => Deferred<T>;
};

function messageOf(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  if (isObject(err) && typeof err.message === 'string') return err.message;
  return String(err);
}

const failed = (err: unknown): BpmnValidation => ({ ok: false, warnings: [messageOf(err)] });
const crashed = (err: unknown): BpmnValidation => ({
  ok: false,
  warnings: [`validator crashed: ${messageOf(err)}`],
});

function collectWarnings(defs: unknown): string[] {
  if (!isObject(defs)) throw new Error('empty parse result');
  const parsed = defs;
  const warnings: string[] = [];

  for (const w of Array.isArray(parsed.warnings) ? parsed.warnings : []) {
    const msg =
      typeof w === 'string' ? w : isObject(w) && typeof w.message === 'string' ? w.message : '';
    if (msg) warnings.push(msg);
  }

  const seen = new Set<unknown>();
  const ids = new Map<string, number>();
  const flows: ModdleElement[] = [];

  const visit = (el: unknown) => {
    if (!isObject(el) || seen.has(el)) return;
    seen.add(el);
    const e = el as ModdleElement;
    if (typeof e.id === 'string' && e.id) ids.set(e.id, (ids.get(e.id) ?? 0) + 1);
    if (e.$type === 'bpmn:SequenceFlow' || e.$type === 'bpmn:MessageFlow') flows.push(e);
    for (const list of [e.flowElements, e.messageFlows, e.rootElements]) {
      if (Array.isArray(list)) for (const child of list) visit(child);
    }
  };
  if (isObject(parsed.rootElement)) visit(parsed.rootElement);

  for (const [id, count] of ids) {
    if (count > 1) warnings.push(`duplicate id <${id}> used by ${count} elements`);
  }

  for (const flow of flows) {
    for (const prop of ['sourceRef', 'targetRef'] as const) {
      if (!isObject(flow[prop])) {
        const raw = flow.$attrs?.[prop];
        warnings.push(
          `${flow.$type} <${flow.id ?? '?'}> has unresolved ${prop}${typeof raw === 'string' ? ` <${raw}>` : ''}`,
        );
      }
    }
  }

  const defaults = new Map<ModdleElement, number>();
  for (const flow of flows) {
    const src = flow.sourceRef;
    if (!isObject(src) || typeof src.$type !== 'string' || !src.$type.endsWith('Gateway')) continue;
    const marked = flow.$attrs?.default;
    if (marked === 'true' || marked === '1' || marked === true) {
      defaults.set(src, (defaults.get(src) ?? 0) + 1);
    }
  }
  for (const [gateway, count] of defaults) {
    if (count > 1) warnings.push(`gateway <${gateway.id ?? '?'}> has ${count} default outgoing flows`);
  }

  return warnings;
}

export function validateBpmnXml(xml: string, moddle: ModdleLike): Promise<BpmnValidation> {
  const { promise, resolve } = promiseCtor.withResolvers<BpmnValidation>();
  let settled = false;
  const done = (result: BpmnValidation) => {
    if (settled) return;
    settled = true;
    resolve(result);
  };
  const inspect = (defs: unknown) => {
    try {
      const warnings = collectWarnings(defs);
      done({ ok: warnings.length === 0, warnings });
    } catch (err) {
      done(crashed(err));
    }
  };

  try {
    const ret: unknown = moddle.fromXML(xml, (err, defs) => {
      if (err) done(failed(err));
      else inspect(defs);
    });
    if (isThenable(ret)) {
      ret.then(inspect, (err) => done(failed(err)));
    }
  } catch (err) {
    done(crashed(err));
  }

  return promise;
}
