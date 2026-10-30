import { ROOT_LISTS } from '../rootElements';
import { issue, type RuleContext } from './context';

export function checkIds(ctx: RuleContext): void {
  const { graph, issues, elements, flows, pools, lanes } = ctx;

  // 1. One namespace for process, pools, lanes, elements and flows.
  const seen = new Map<string, string>();
  const claim = (id: string, label: string) => {
    const previous = seen.get(id);
    if (previous !== undefined) {
      issues.push(
        issue(
          'duplicate-id',
          'error',
          `id ${id} is used by both ${previous} and ${label}`,
        ),
      );
      return;
    }
    seen.set(id, label);
  };
  claim(graph.process.id, 'process');
  for (const { key } of ROOT_LISTS) for (const root of graph[key] ?? []) claim(root.id, `${key.slice(0, -1)} ${root.id}`);
  for (const pool of pools) claim(pool.id, `pool ${pool.id}`);
  for (const lane of lanes) claim(lane.id, `lane ${lane.id}`);
  for (const element of elements) claim(element.id, `${element.type} ${element.id}`);
  for (const flow of flows) claim(flow.id, `flow ${flow.id}`);
}
