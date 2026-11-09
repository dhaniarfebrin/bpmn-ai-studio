import { create } from 'zustand';
import type { DocItem, DocTemplate, SectionId } from '@/lib/reqdoc/model';
import { emptyReqdoc, type ReqdocState } from '@/lib/reqdoc/reqdocRecord';
import { loadReqdoc, saveReqdoc } from '@/lib/reqdoc/reqdocStorage';

/** A section the model wrote, waiting for Apply or Discard. `digest` is the input it was written for. */
export interface AiDraft {
  items: DocItem[];
  digest: string;
}

/** The AI narrative of this visit: never stored, and gone when the workspace closes. */
export interface AiState {
  /** Sections being written; empty when idle. */
  running: SectionId[];
  /** Characters received so far, for the progress line. */
  chars: number;
  drafts: Partial<Record<SectionId, AiDraft>>;
  /** Sections the last call was asked for and the model did not deliver. */
  failed: SectionId[];
  /** Why nothing was started: no AI provider set up, or the Assistant is busy. */
  notice: 'needs-key' | 'busy' | null;
  /** The friendly message of a provider error. */
  error: string | null;
}

export const idleAi = (): AiState => ({
  running: [],
  chars: 0,
  drafts: {},
  failed: [],
  notice: null,
  error: null,
});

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
  /** How many deleted steps' notes the last clean-up removed (this visit only); 0 hides the notice. */
  droppedNotes: number;
  setDroppedNotes: (n: number) => void;
  ai: AiState;
  setAi: (patch: Partial<AiState> | ((ai: AiState) => Partial<AiState>)) => void;
}

export const useReqdocStore = create<ReqdocStore>()((set, get) => ({
  open: false,
  openWorkspace: () =>
    set({ open: true, state: loadReqdoc(), saveFailed: false, ai: idleAi(), droppedNotes: 0 }),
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
  droppedNotes: 0,
  setDroppedNotes: (droppedNotes) => set({ droppedNotes }),
  ai: idleAi(),
  setAi: (patch) =>
    set((s) => ({ ai: { ...s.ai, ...(typeof patch === 'function' ? patch(s.ai) : patch) } })),
}));

/** Opens the workspace on `template`, as the Export menu does, then switches the template. */
export function openReqdocWith(template: DocTemplate): void {
  const store = useReqdocStore.getState();
  store.openWorkspace();
  store.change((state) => ({ ...state, meta: { ...state.meta, template } }));
}
