import { clearArrangedByHand } from '@/lib/arrangedByHand';
import { clearCanvasDraft } from '@/lib/canvasDraftStorage';
import { clearForms } from '@/lib/forms/formStorage';
import { clearReqdoc } from '@/lib/reqdoc/reqdocStorage';
import { useAppStore } from './useAppStore';

/**
 * Everything the diagram being cleared owns in storage and in the app store. Reset runs this one list,
 * so a store that is added to SCOPED_BASE_KEYS must be cleared here or named in the test's keep list.
 */
export function clearDiagramStorage(): void {
  const { clearRichGraph, resetEngineLossy } = useAppStore.getState();
  clearRichGraph();
  clearCanvasDraft();
  // The requirements document (id registry, edited sections, cover fields) belongs to the diagram being cleared.
  clearReqdoc();
  // The forms follow the tasks of the diagram being cleared.
  clearForms();
  clearArrangedByHand();
  resetEngineLossy();
}
