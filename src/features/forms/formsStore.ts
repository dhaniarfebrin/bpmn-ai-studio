import { create } from 'zustand';
import { loadForms, countFormSnapshots } from '@/lib/forms/formStorage';
import type { Reattached } from '@/lib/forms/formStorage';
import type { DraftTask } from '@/lib/forms/formDraft';
import type { MergeResult } from '@/lib/forms/formMerge';
import type { FormProgress, FormsProposal } from '@/lib/forms/formTransport';
import type { FormIssue } from '@/lib/forms/formValidate';
import type { FormSpec } from '@/lib/forms/formSpec';
import type { FormHistory } from '@/lib/forms/formOps';

export type FormsTab = 'properties' | 'form' | 'decision';
export type WorkspaceView = 'edit' | 'preview';

/** What the toast after a removal says, and what its Undo does. */
export interface RemovedNotice {
  id: number;
  text: string;
  undo: () => void;
}

/** A generation in flight: what the model has written so far (ghost cards) and where it is. */
export interface GenState {
  /** User Tasks being written, in flow order. */
  taskIds: string[];
  phase: FormProgress['phase'];
  tasksTotal: number;
  tasksDone: number;
  fieldsDone: number;
  draft: DraftTask[];
  error: string | null;
}

/** A finished generation waiting for Apply or Discard. Nothing is stored until Apply. */
export interface ReviewState {
  /** Task ids with a proposed form, in flow order. */
  order: string[];
  results: Record<string, MergeResult>;
  names: Record<string, string>;
  failed: FormsProposal['failed'];
  skipped: FormsProposal['skipped'];
  issues: FormIssue[];
}

interface FormsState {
  tab: FormsTab;
  setTab: (tab: FormsTab) => void;
  workspaceOpen: boolean;
  view: WorkspaceView;
  setView: (view: WorkspaceView) => void;
  openWorkspace: () => void;
  closeWorkspace: () => void;
  /** The walkthrough (presenter view) is showing. It replaces the workspace and hides the editing chrome. */
  walkOpen: boolean;
  openWalk: () => void;
  closeWalk: () => void;
  /** Stored forms of the open diagram by task id; `reloadForms` re-reads them after a write. */
  forms: Record<string, FormSpec>;
  snapshotCount: number;
  reloadForms: () => void;
  gen: GenState | null;
  setGen: (gen: GenState | null) => void;
  review: ReviewState | null;
  setReview: (review: ReviewState | null) => void;
  reattached: Reattached[];
  setReattached: (items: Reattached[]) => void;
  /** The one-click offer after the first diagram is showing. */
  offer: boolean;
  setOffer: (offer: boolean) => void;
  /** The offer waits while an interview asks its questions (the chat sets it); it shows when the interview ends. */
  offerHeld: boolean;
  setOfferHeld: (held: boolean) => void;
  /** An action refused or failed, shown once in the Form tab and the workspace. */
  notice: string | null;
  setNotice: (message: string | null) => void;
  /** Undo history of each form being edited by hand. Only valid while `present` is the stored form (see formEditor). */
  histories: Record<string, FormHistory>;
  setHistory: (taskId: string, history: FormHistory | null) => void;
  /** Ids of the selected fields of the open form, the last one being the one the inspector shows. */
  selection: string[];
  setSelection: (ids: string[]) => void;
  /** The key of each field is shown small on its card. */
  showKeys: boolean;
  setShowKeys: (show: boolean) => void;
  /** A field or form just removed by hand: a toast offers Undo. */
  removed: RemovedNotice | null;
  setRemoved: (removed: RemovedNotice | null) => void;
}

export const useFormsStore = create<FormsState>()((set) => ({
  tab: 'properties',
  setTab: (tab) => set({ tab }),
  workspaceOpen: false,
  view: 'edit',
  setView: (view) => set({ view }),
  openWorkspace: () => set({ workspaceOpen: true }),
  closeWorkspace: () => set({ workspaceOpen: false, selection: [] }),
  walkOpen: false,
  openWalk: () => set({ walkOpen: true, workspaceOpen: false, selection: [] }),
  closeWalk: () => set({ walkOpen: false }),
  forms: {},
  snapshotCount: 0,
  reloadForms: () => set({ forms: loadForms().forms, snapshotCount: countFormSnapshots() }),
  gen: null,
  setGen: (gen) => set({ gen }),
  review: null,
  setReview: (review) => set({ review }),
  reattached: [],
  setReattached: (reattached) => set({ reattached }),
  offer: false,
  setOffer: (offer) => set({ offer }),
  offerHeld: false,
  setOfferHeld: (offerHeld) => set({ offerHeld }),
  notice: null,
  setNotice: (notice) => set({ notice }),
  histories: {},
  setHistory: (taskId, history) =>
    set((state) => {
      const { [taskId]: _old, ...rest } = state.histories;
      void _old;
      return { histories: history ? { ...rest, [taskId]: history } : rest };
    }),
  selection: [],
  setSelection: (selection) => set({ selection }),
  showKeys: true,
  setShowKeys: (showKeys) => set({ showKeys }),
  removed: null,
  setRemoved: (removed) => set({ removed }),
}));
