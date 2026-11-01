import { rekeyForms } from '@/lib/forms/formStorage';
import type { IdRename } from '@/lib/richGraphNormalize';
import { useAppStore } from '@/store/useAppStore';
import { useFormsStore } from './formsStore';

/**
 * User Tasks took another id (see `settleGraph`): their forms move with them and the open Form tab is told.
 * Call in the same step that stores the graph, so no render shows a form without its task.
 */
export function followTaskMoves(moves: IdRename[]): void {
  if (moves.length === 0 || rekeyForms(moves) === 0) return;
  const forms = useFormsStore.getState();
  forms.reloadForms();
  const active = useAppStore.getState().activeFormTaskId;
  const moved = moves.find((move) => move.from === active);
  if (moved) useAppStore.getState().setActiveFormTaskId(moved.to);
}
