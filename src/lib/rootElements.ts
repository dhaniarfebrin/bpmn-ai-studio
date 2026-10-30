import type { RichGraph, RichGraphRoot } from './richGraphSchema';

/** The graph lists that hold the root elements events, tasks and message flows point to. */
export type RootListKey = 'messages' | 'signals' | 'errors' | 'escalations';

export const ROOT_LISTS: readonly { key: RootListKey; type: string; codeProp?: string }[] = [
  { key: 'messages', type: 'bpmn:Message' },
  { key: 'signals', type: 'bpmn:Signal' },
  { key: 'errors', type: 'bpmn:Error', codeProp: 'errorCode' },
  { key: 'escalations', type: 'bpmn:Escalation', codeProp: 'escalationCode' },
];

type Lists = Partial<Pick<RichGraph, RootListKey>>;

/** Every root element of the graph with the list it sits in. */
export function rootEntries(graph: Lists): { key: RootListKey; root: RichGraphRoot }[] {
  return ROOT_LISTS.flatMap(({ key }) => (graph[key] ?? []).map((root) => ({ key, root: root as RichGraphRoot })));
}

/** The list an element's `ref` points into, or undefined when the element cannot carry one. */
export function refListOf(item: { type?: string; eventDefinition?: string }): RootListKey | undefined {
  switch (item.eventDefinition) {
    case 'message':
      return 'messages';
    case 'signal':
      return 'signals';
    case 'error':
      return 'errors';
    case 'escalation':
      return 'escalations';
    case undefined:
      return item.type === 'bpmn:SendTask' || item.type === 'bpmn:ReceiveTask' ? 'messages' : undefined;
    default:
      return undefined;
  }
}
