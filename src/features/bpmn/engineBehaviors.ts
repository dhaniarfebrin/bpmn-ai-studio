// @ts-expect-error - untyped package
import CamundaCloudBehaviors from 'camunda-bpmn-js-behaviors/lib/camunda-cloud';
// @ts-expect-error - untyped package
import CamundaPlatformBehaviors from 'camunda-bpmn-js-behaviors/lib/camunda-platform';
import type { ModuleDeclaration } from 'didi';
import type { ExecutionTarget } from '@/lib/bpmnModdle';

/** Name of the service that suspends the engine behaviors; the incremental apply looks it up by this name. */
export const BEHAVIORS_GATE = 'behaviorsGate';

export interface BehaviorsGate {
  suspended: boolean;
}

type Listener = (...args: unknown[]) => unknown;
type EventBusLike = { on: (...args: unknown[]) => unknown } & Record<string, unknown>;
type BehaviorType = ['type', (new (...args: unknown[]) => unknown) & { $inject?: string[] }];
type BehaviorsModule = { __init__: string[] } & Record<string, unknown>;

// An event bus whose listeners do nothing while the gate is suspended. Only the behaviors get this
// one; every other service keeps the real bus. All of a behavior's listeners are gated, not only
// the command-stack ones: the Camunda 8 copy-paste behavior hooks `moddleCopy.*` and drops engine
// properties while an element is copied, which the incremental apply does to carry them over.
function gatedBus(bus: EventBusLike, gate: BehaviorsGate): EventBusLike {
  return new Proxy(bus, {
    get(target, prop) {
      if (prop === 'on') {
        // CommandInterceptor registers `on(event, priority, handler, that)`; other callers may omit the priority.
        return (events: unknown, priority: unknown, callback?: unknown, that?: unknown) => {
          const hasPriority = typeof priority === 'number';
          const handler = (hasPriority ? callback : priority) as Listener;
          const wrapped: Listener = function (this: unknown, ...args) {
            return gate.suspended ? undefined : handler.apply(this, args);
          };
          return hasPriority ? target.on(events, priority, wrapped, that) : target.on(events, wrapped, callback);
        };
      }
      const value = target[prop as string];
      return typeof value === 'function' ? (value as Listener).bind(target) : value;
    },
  });
}

/**
 * The engine's modeling behaviors (clean-ups and defaults that rewrite extension elements when an
 * element is created, changed or removed), with their command listeners behind a gate. The
 * incremental apply suspends the gate: it copies engine data from the target diagram, and a behavior
 * rewriting that data on create would make the canvas differ from the graph.
 */
function gatedBehaviors(source: BehaviorsModule): ModuleDeclaration {
  const gate: BehaviorsGate = { suspended: false };
  const module: Record<string, unknown> = { ...source };
  for (const name of source.__init__) {
    const [kind, Behavior] = source[name] as BehaviorType;
    const inject = Behavior.$inject ?? [];
    const Gated = function (...args: unknown[]) {
      return new Behavior(...args.map((arg, i) => (inject[i] === 'eventBus' ? gatedBus(arg as EventBusLike, gate) : arg)));
    } as unknown as { $inject: string[] };
    Gated.$inject = inject;
    module[name] = [kind, Gated];
  }
  module[BEHAVIORS_GATE] = ['value', gate];
  return module as unknown as ModuleDeclaration;
}

/**
 * The modeling behaviors of one target as a bpmn-js module, with a suspend gate (`behaviorsGate`).
 * Plain BPMN has none. Build a fresh one for each modeler: the gate belongs to it.
 */
export function behaviorsFor(target: ExecutionTarget): ModuleDeclaration[] {
  if (target === 'c7') return [gatedBehaviors(CamundaPlatformBehaviors)];
  if (target === 'c8') return [gatedBehaviors(CamundaCloudBehaviors)];
  return [];
}
