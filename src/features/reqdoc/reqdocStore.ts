import { create } from 'zustand';
import { emptyReqdoc, type ReqdocState } from '@/lib/reqdoc/reqdocRecord';
import { loadReqdoc, saveReqdoc } from '@/lib/reqdoc/reqdocStorage';

/**
 * State of the requirements-document workspace. Light on purpose: the top bar and the host read it, so
 * nothing here may pull in the document builder or the renderers (they load with the workspace). The stored
 * record (reqdocStorage) is the truth; `state` mirrors it for the screens.
 */
interface ReqdocStore {
  open: boolean;
  /** Reads the stored state, then shows the workspace. */
  openWorkspace: () => void;
  closeWorkspace: () => void;
  state: ReqdocState;
  /** The last change could not be stored (full storage, another tab, a newer build); it is kept for this session. */
  saveFailed: boolean;
  /** Applies `edit` to the state and stores the result. False when the write was refused. */
  change: (edit: (state: ReqdocState) => ReqdocState) => boolean;
}

export const useReqdocStore = create<ReqdocStore>()((set, get) => ({
  open: false,
  openWorkspace: () => set({ open: true, state: loadReqdoc(), saveFailed: false }),
  closeWorkspace: () => set({ open: false }),
  state: emptyReqdoc(),
  saveFailed: false,
  change: (edit) => {
    const next = edit(get().state);
    if (next === get().state) return true;
    const stored = saveReqdoc(next);
    set({ state: next, saveFailed: !stored });
    return stored;
  },
}));
