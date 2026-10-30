import { refListOf, ROOT_LISTS, type RootListKey } from '../rootElements';
import { issue, type RuleContext } from './context';

export function checkRefs(ctx: RuleContext): void {
  const { graph, issues, elements, flows } = ctx;

  // A `ref` names a root element of the kind the event, task or message flow needs.
  const kinds = new Map<string, RootListKey>();
  for (const { key } of ROOT_LISTS) for (const root of graph[key] ?? []) if (!kinds.has(root.id)) kinds.set(root.id, key);
  const check = (ref: string, expected: RootListKey | undefined, label: string, ids: { elementId?: string; flowId?: string }) => {
    const found = kinds.get(ref);
    const noun = expected?.slice(0, -1);
    if (expected === undefined) {
      issues.push(issue('invalid-ref', 'error', `${label} cannot point to a root element`, ids));
    } else if (found === undefined) {
      issues.push(issue('dangling-ref', 'error', `${label} points to missing ${noun} ${ref}`, ids));
    } else if (found !== expected) {
      issues.push(issue('invalid-ref', 'error', `${label} must point to a ${noun}, but ${ref} is a ${found.slice(0, -1)}`, ids));
    }
  };
  for (const element of elements) {
    if (element.ref !== undefined) check(element.ref, refListOf(element), element.id, { elementId: element.id });
  }
  for (const flow of flows) {
    if (flow.ref !== undefined) check(flow.ref, flow.kind === 'message' ? 'messages' : undefined, `flow ${flow.id}`, { flowId: flow.id });
  }
}
