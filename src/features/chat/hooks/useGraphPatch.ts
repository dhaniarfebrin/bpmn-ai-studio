import { useCallback, useEffect } from 'react';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { useAppStore } from '@/store/useAppStore';
import type { GraphPatcher } from '@/features/bpmn/BpmnModelerContext';
import type { DiagramTarget } from '@/features/bpmn/canvasSync';
import { recordDiagnostic } from '@/lib/diagnostics';
import type { RichGraph } from '@/lib/richGraphSchema';
import { reconcileCanvas } from '../submit/reconcileCanvas';
import type { AppliedCanvas } from '../submit/types';

type ReplaceDiagram = (
  graph: RichGraph,
  label: string,
  target?: DiagramTarget,
  options?: { keepPositions?: boolean; snapshot?: boolean },
) => Promise<void>;

type PatchDeps = {
  getModeler: () => BpmnModeler | null;
  setGraphPatcher: (patcher: GraphPatcher | null) => void;
  applied: AppliedCanvas;
  replaceDiagram: ReplaceDiagram;
};

type Shape = { id: string };
type Selection = { get: () => Shape[]; select: (elements: Shape[]) => void };
type Registry = { get: (id: string) => Shape | undefined };

const selectedIds = (modeler: BpmnModeler): string[] => {
  try {
    return modeler.get<Selection>('selection').get().map((shape) => shape.id);
  } catch {
    return [];
  }
};

// A render imports the diagram again and drops the selection; the panel the user is working in follows it.
const reselect = (modeler: BpmnModeler | null, ids: string[]) => {
  if (!modeler || ids.length === 0) return;
  try {
    const registry = modeler.get<Registry>('elementRegistry');
    const shapes = ids.map((id) => registry.get(id)).filter((shape): shape is Shape => !!shape);
    if (shapes.length > 0) modeler.get<Selection>('selection').select(shapes);
  } catch {
    // The selection is a convenience.
  }
};

/**
 * The graph patch action of the modeler context: a change to the stored graph that does not come from the model
 * (linking a Business Rule Task to a decision). Same path as an engine change: manual canvas edits are read in
 * first, the diagram renders again with the shapes where the user put them, and a restore point is left.
 */
export function useGraphPatch({ getModeler, setGraphPatcher, applied, replaceDiagram }: PatchDeps) {
  const patchGraph = useCallback<GraphPatcher>(
    async (patch, label) => {
      const { richGraph, assistantBusy } = useAppStore.getState();
      if (!richGraph) return { ok: false, reason: 'no-diagram' };
      if (assistantBusy) return { ok: false, reason: 'busy' };
      const modeler = getModeler();
      if (!modeler) return { ok: false, reason: 'failed' };
      useAppStore.getState().setAssistantBusy(true);
      try {
        const base = (await reconcileCanvas({ modeler }, richGraph, { applied })) ?? richGraph;
        const next = patch(base);
        if (next === base) return { ok: true, changed: false };
        const selected = selectedIds(modeler);
        await replaceDiagram(next, label, undefined, { keepPositions: true });
        reselect(getModeler(), selected);
        return { ok: true, changed: true };
      } catch (err) {
        recordDiagnostic('error', 'Graph patch failed', err instanceof Error ? err.message : String(err));
        return { ok: false, reason: 'failed' };
      } finally {
        useAppStore.getState().setAssistantBusy(false);
      }
    },
    [applied, getModeler, replaceDiagram],
  );

  useEffect(() => {
    setGraphPatcher(patchGraph);
    return () => setGraphPatcher(null);
  }, [patchGraph, setGraphPatcher]);
}
