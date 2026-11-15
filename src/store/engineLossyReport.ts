import { lossyToReport, takeHeldEngineLossy } from '@/lib/engineLossy';
import type { RichGraph } from '@/lib/richGraphSchema';
import { useAppStore } from './useAppStore';

/** Adds items to the list the user sees. Nothing for a plain-BPMN diagram. */
export function reportEngineLossy(items: readonly string[], graph: RichGraph | null): void {
  const report = lossyToReport(items, graph);
  if (report.length > 0) useAppStore.getState().addEngineLossy(report);
}

/** Reports what an edit dropped, once the edit is on the canvas. */
export function releaseHeldEngineLossy(graph: RichGraph | null): void {
  reportEngineLossy(takeHeldEngineLossy(), graph);
}
