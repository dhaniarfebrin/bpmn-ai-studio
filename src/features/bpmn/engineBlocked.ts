import type { ExecutionTarget } from '@/lib/bpmnModdle';
import { readLink } from '@/lib/dmn/decisionLink';
import type { RichGraph } from '@/lib/richGraphSchema';
import { t } from '@/i18n';
import type { TargetChangeResult } from './BpmnModelerContext';

const MAX_NAMES = 3;

// The Business Rule Tasks that call a decision: going to plain BPMN would drop their result variable and mapping.
function linkedTaskNames(graph: RichGraph | null, from: ExecutionTarget): string[] {
  return (graph?.elements ?? []).filter((element) => readLink(element, from)).map((element) => element.name?.trim() || element.id);
}

// Why a change was refused, in the user's words.
export function blockedText(result: Extract<TargetChangeResult, { ok: false }>, from: ExecutionTarget, graph: RichGraph | null): string {
  switch (result.reason) {
    case 'engine-to-engine':
      return t('target.blocked.engineToEngine');
    case 'has-engine-data': {
      const engine = t(from === 'c8' ? 'target.c8' : 'target.c7');
      const linked = linkedTaskNames(graph, from);
      if (linked.length === 0) return t('target.blocked.hasEngineData', { engine });
      const names = `${linked.slice(0, MAX_NAMES).join(', ')}${linked.length > MAX_NAMES ? ', …' : ''}`;
      return linked.length === 1
        ? t('target.blocked.hasDecisionLink.one', { names, engine })
        : t('target.blocked.hasDecisionLink', { n: linked.length, names, engine });
    }
    case 'busy':
      return t('target.blocked.busy');
    default:
      return t('target.blocked.failed');
  }
}
