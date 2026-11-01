import { useAppStore } from '@/store/useAppStore';
import { friendlyProviderError } from '@/lib/providerErrors';
import { getProviderDisplayName } from '@/lib/providers';
import { buildFormContext } from '@/lib/forms/formContext';
import {
  loadForms,
  pushFormSnapshot,
  saveManyForms,
  undoToFormSnapshot,
} from '@/lib/forms/formStorage';
import { generateForms, type FormProgress } from '@/lib/forms/formTransport';
import type { RichGraph } from '@/lib/richGraphSchema';
import { t } from '@/i18n';
import { useFormsStore, type GenState } from './formsStore';

/**
 * Orchestrates one AI generation for the UI: progress into the store (ghost cards), the finished proposal as a
 * review that waits for Apply, and the apply and undo steps. Storage is written only by `applyReview`.
 */

let controller: AbortController | null = null;

export const isGenerating = (): boolean => controller !== null;

export function cancelGeneration(): void {
  controller?.abort();
}

export interface StartOptions {
  graph: RichGraph;
  /** User Tasks to write. Default: all of them. */
  taskIds?: string[];
  model: string | undefined;
  lang: string;
  request?: string;
}

function progressState(base: GenState, p: FormProgress): GenState {
  return {
    ...base,
    phase: p.phase,
    tasksTotal: p.tasksTotal,
    tasksDone: p.tasksDone,
    fieldsDone: p.fieldsDone,
    draft: p.draft,
  };
}

/** Task ids the model will write (locked forms are left alone), in flow order. */
export function targetsOf(graph: RichGraph, taskIds?: string[]): string[] {
  const ctx = buildFormContext(graph);
  const wanted = taskIds ? new Set(taskIds) : null;
  const stored = loadForms().forms;
  return ctx.taskIds.filter((id) => (!wanted || wanted.has(id)) && !stored[id]?.meta.locked);
}

export async function startGeneration(opts: StartOptions): Promise<void> {
  if (controller) return;
  const store = useFormsStore.getState();
  const targets = targetsOf(opts.graph, opts.taskIds);
  store.setReview(null);
  store.setNotice(null);
  if (targets.length === 0) {
    store.setNotice(t('forms.generate.allLocked'));
    return;
  }
  const abort = new AbortController();
  controller = abort;
  let state: GenState = {
    taskIds: targets,
    phase: 'context',
    tasksTotal: targets.length,
    tasksDone: 0,
    fieldsDone: 0,
    draft: [],
    error: null,
  };
  store.setGen(state);
  useAppStore.getState().setAssistantBusy(true);
  try {
    const proposal = await generateForms(opts.graph, {
      taskIds: targets,
      model: opts.model,
      lang: opts.lang,
      request: opts.request,
      forms: loadForms().forms,
      signal: abort.signal,
      onProgress: (p) => {
        state = progressState(state, p);
        useFormsStore.getState().setGen(state);
      },
    });
    const results: Record<string, (typeof proposal.results)[number]['merge']> = {};
    const names: Record<string, string> = {};
    for (const r of proposal.results) {
      results[r.taskId] = r.merge;
      names[r.taskId] = proposal.context.byId.get(r.taskId)?.name ?? '';
    }
    useFormsStore.getState().setReview({
      order: proposal.results.map((r) => r.taskId),
      results,
      names,
      failed: proposal.failed,
      skipped: proposal.skipped,
      issues: proposal.issues,
    });
    useFormsStore.getState().setGen(null);
  } catch (error) {
    if (abort.signal.aborted) useFormsStore.getState().setGen(null);
    else {
      const provider = useAppStore.getState().provider;
      const message = friendlyProviderError(error, getProviderDisplayName(provider));
      useFormsStore.getState().setGen({ ...state, error: message });
    }
  } finally {
    controller = null;
    useAppStore.getState().setAssistantBusy(false);
  }
}

/** Saves the proposal as the forms, after a snapshot so "undo" can bring the old ones back. False when refused. */
export function applyReview(): boolean {
  const store = useFormsStore.getState();
  const review = store.review;
  if (!review) return false;
  pushFormSnapshot('AI forms');
  const specs = review.order
    .filter((id) => !review.results[id].skipped)
    .map((id) => review.results[id].spec);
  if (specs.length > 0 && !saveManyForms(specs, review.names)) {
    store.setNotice(t('forms.review.applyFailed'));
    return false;
  }
  store.reloadForms();
  store.setReview(null);
  return true;
}

export function discardReview(): void {
  useFormsStore.getState().setReview(null);
}

/** Puts the forms back as they were before the last applied AI generation. */
export function undoLastAi(): boolean {
  const restored = undoToFormSnapshot();
  useFormsStore.getState().reloadForms();
  return restored !== null;
}
