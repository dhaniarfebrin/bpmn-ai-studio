import { useMemo } from 'react';
import { Braces, Network, Sigma, Table2 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { linkIssues, type LinkIssue } from '@/lib/dmn/decisionLink';
import type { RichGraph } from '@/lib/richGraphSchema';
import { useT } from '@/i18n';
import type { DmnViewItem, DmnViewType } from './dmnStore';

export const VIEW_ICON: Record<DmnViewType, LucideIcon> = {
  drd: Network,
  decisionTable: Table2,
  literalExpression: Sigma,
  boxedExpression: Braces,
};

/** What a view is called to the user: a table, an expression, the diagram. */
export function useViewKind() {
  const t = useT();
  return (view: DmnViewItem | undefined): string => {
    switch (view?.type) {
      case 'decisionTable':
        return t('dmn.kind.table');
      case 'literalExpression':
        return t('dmn.kind.literal');
      case 'boxedExpression':
        return t('dmn.kind.boxed');
      default:
        return t('dmn.kind.drd');
    }
  };
}

/** A line under a decision's name: its kind, and for a table its rules and hit policy. */
export function useViewMeta() {
  const t = useT();
  const kind = useViewKind();
  return (view: DmnViewItem): string => {
    if (view.type === 'decisionTable') {
      const rules = view.rules === 1 ? t('dmn.list.rules.one') : t('dmn.list.rules', { n: view.rules ?? 0 });
      return `${rules} · ${view.hitPolicy ?? ''}`.replace(/ · $/, '');
    }
    return kind(view);
  };
}

/** Issues the card and the chip list: the links between the process and these decisions. */
export function useDmnIssues(graph: RichGraph | null, views: DmnViewItem[]): LinkIssue[] {
  return useMemo(() => {
    if (!graph) return [];
    const ids = views.filter((v) => v.type === 'decisionTable' || v.type === 'literalExpression').map((v) => v.id);
    return linkIssues(graph, ids.map((id) => ({ id })));
  }, [graph, views]);
}
