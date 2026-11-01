import { useCanvasSelection } from './useCanvasSelection';
import { useFormsStore, type FormsTab } from './formsStore';

/**
 * The tab of the Properties card that is showing. The Decision tab exists only while a Business Rule Task is
 * selected: with another selection the card shows Properties, and the choice comes back with the next task.
 */
export function useVisibleTab(): { tab: FormsTab; hasDecisionTab: boolean } {
  const stored = useFormsStore((s) => s.tab);
  const hasDecisionTab = useCanvasSelection()?.type === 'bpmn:BusinessRuleTask';
  return { tab: stored === 'decision' && !hasDecisionTab ? 'properties' : stored, hasDecisionTab };
}
