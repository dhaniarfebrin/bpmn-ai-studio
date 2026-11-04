import { useAppStore } from '@/store/useAppStore';
import { clearArrangedByHand } from './arrangedByHand';
import { clearCanvasDraft } from './canvasDraftStorage';
import { clearForms } from './forms/formStorage';
import { clearReqdoc } from './reqdoc/reqdocStorage';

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
