import { useEffect, useMemo, useState } from 'react';
import { Braces, Network, Sigma, Table2 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ExecutionTarget } from '@/lib/bpmnModdle';
import { linkIssues } from '@/lib/dmn/decisionLink';
import type { DmnIssue } from '@/lib/dmn/dmnValidate';
import type { RichGraph } from '@/lib/richGraphSchema';
import { useT } from '@/i18n';
import { dmnIssueText } from './dmnIssueText';
import { useDmnStore, type DmnViewItem, type DmnViewType } from './dmnStore';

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

/** One line of the issues list: a problem with a link between the process and the decisions, or with the decisions. */
export interface DmnIssueItem {
  key: string;
  severity: 'error' | 'warning';
  text: string;
}

/** Longest list the card and the chip show; the rest is counted. */
export const MAX_ISSUES_SHOWN = 8;

const VALIDATE_DELAY_MS = 400;

/**
 * What `validateDmnXml` (FEEL, structure, engine rules) finds in the stored decisions. dmn-moddle and the FEEL
 * linter load with the first check, not with the workspace; the check waits for the edits to settle.
 */
function useDmnValidation(xml: string | null, target: ExecutionTarget): DmnIssue[] {
  const [found, setFound] = useState<{ xml: string; target: ExecutionTarget; issues: DmnIssue[] } | null>(null);
  useEffect(() => {
    if (!xml) return;
    let current = true;
    const timer = window.setTimeout(() => {
      void import('@/lib/dmn/dmnValidate')
        .then((m) => m.validateDmnXml(xml, target))
        .then((issues) => current && setFound({ xml, target, issues }))
        .catch(() => undefined);
    }, VALIDATE_DELAY_MS);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [xml, target]);
  // An answer for an older document is not shown for this one.
  return xml !== null && found?.xml === xml && found.target === target ? found.issues : [];
}

/** Issues the card and the chip list: errors of the decisions first, then the links, then the engine warnings. */
export function useDmnIssues(graph: RichGraph | null, views: DmnViewItem[]): DmnIssueItem[] {
  const t = useT();
  const xml = useDmnStore((s) => s.xml);
  const storedTarget = useDmnStore((s) => s.target);
  const validation = useDmnValidation(xml, graph?.target ?? storedTarget);
  return useMemo(() => {
    const items: DmnIssueItem[] = validation.map((issue, i) => ({
      key: `${issue.code}-${issue.ids.join(',')}-${i}`,
      severity: issue.severity,
      text: dmnIssueText(issue, t),
    }));
    if (graph) {
      const ids = views.filter((v) => v.type === 'decisionTable' || v.type === 'literalExpression').map((v) => v.id);
      for (const issue of linkIssues(graph, ids.map((id) => ({ id })))) {
        items.push({
          key: `${issue.code}-${issue.elementId}`,
          severity: 'warning',
          text:
            issue.code === 'dangling'
              ? t('dmn.issue.dangling', { name: issue.name, decision: issue.decisionId ?? '' })
              : t('dmn.issue.unlinked', { name: issue.name }),
        });
      }
    }
    // Stable: errors first, each group in the order it was found.
    return [...items.filter((i) => i.severity === 'error'), ...items.filter((i) => i.severity === 'warning')];
  }, [graph, validation, views, t]);
}
