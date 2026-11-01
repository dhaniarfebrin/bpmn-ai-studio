import { useCallback } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { useBpmnModeler } from '@/features/bpmn/BpmnModelerContext';
import { useModelSelection } from '@/features/chat/hooks/useModelSelection';
import { t } from '@/i18n';
import { startGeneration, targetsOf } from './formsGenerate';
import { useFormsStore } from './formsStore';

/** Opens the form workspace on one task. */
export function openForm(taskId: string): void {
  useAppStore.getState().setActiveFormTaskId(taskId);
  useFormsStore.getState().openWorkspace();
}

/** Starts an AI generation for some or all User Tasks and opens the workspace on the first one. */
export function useGenerateForms() {
  const { syncPlaceholders } = useBpmnModeler();
  const provider = useAppStore((s) => s.provider);
  const isConfigured = useAppStore((s) => s.isConfigured);
  const locale = useAppStore((s) => s.locale);
  const { defaultModel } = useModelSelection(provider, '');

  return useCallback(
    async (taskIds?: string[], request?: string) => {
      if (!isConfigured) {
        useFormsStore.getState().setNotice(t('forms.generate.needsAi'));
        return;
      }
      if (useAppStore.getState().assistantBusy) return;
      // Steps drawn by hand since the last render are not in the graph yet.
      await syncPlaceholders();
      const graph = useAppStore.getState().richGraph;
      if (!graph) return;
      const first = targetsOf(graph, taskIds)[0];
      if (first) openForm(first);
      await startGeneration({
        graph,
        taskIds,
        // The model the composer shows, else the provider's default.
        model: useAppStore.getState().composerModel || defaultModel || undefined,
        lang: locale,
        request,
      });
    },
    [isConfigured, syncPlaceholders, defaultModel, locale]
  );
}
