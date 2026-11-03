import { create } from 'zustand';
import type { ExecutionTarget } from '@/lib/bpmnModdle';
import type { IdTargetKind } from '@/lib/dmn/dmnIds';
import { countDmnSnapshots, loadDmn, saveDmn } from '@/lib/dmn/dmnStorage';
import type { RouteDecision } from '@/lib/routing/routeRequest';
import { useAppStore } from '@/store/useAppStore';

/**
 * State of the Decisions workspace. Light on purpose: the top bar and the chat read it, so nothing here may pull
 * in dmn-moddle or dmn-js (those load with the first use of the workspace, see dmnFiles.ts and DmnEditor.tsx).
 * The stored record (dmnStorage) is the truth; the store mirrors it for the screens and tells the editor when
 * the document was replaced from outside (`revision`).
 */

export type DmnViewType = 'drd' | 'decisionTable' | 'literalExpression' | 'boxedExpression';

/** One thing dmn-js can open: the requirements diagram, or a decision (or knowledge model) with its logic. */
export interface DmnViewItem {
  /** Element id; `drd` for the requirements diagram itself. */
  id: string;
  type: DmnViewType;
  name: string;
  rules?: number;
  hitPolicy?: string;
}

/** What the workspace asks of the editor that owns the dmn-js instance. */
export interface DmnEditorApi {
  open: (id: string) => void;
  undo: () => void;
  redo: () => void;
  /** Writes pending edits to storage and resolves with the XML as saved (null when there is none). */
  flush: () => Promise<string | null>;
  /** Changes the id of the open decision; false when the open view has no such editor. */
  setDecisionId: (id: string) => boolean;
  /** Takes one item out of the selection (the X of its chip). */
  deselect: (id: string) => void;
}

/** One item the user picked in dmn-js: a decision, an input data node, a rule row, an input or an output column. */
export interface DmnSelected {
  id: string;
  kind: IdTargetKind;
  /** The item's own name: decision or input data name, column label (else its expression or name). Empty when none. */
  name: string;
  /** The decision a row or column belongs to. */
  decisionName?: string;
  /** 1-based position of a rule row. */
  row?: number;
}

export interface DmnNotice {
  id: number;
  tone: 'success' | 'info' | 'warning' | 'error';
  text: string;
  body?: string;
  action?: { label: string; run: () => void };
}

/** A decision deleted from the diagram while Business Rule Tasks still link to it: the toast offers Undo. */
export interface DmnRemoved {
  id: number;
  text: string;
  undo: () => void;
}

/** A file waiting for the answer to "Replace decisions?" (D4). Nothing is stored until Replace. */
export interface PendingDmnImport {
  fileName: string;
  xml: string;
  target: ExecutionTarget;
  /** How many decisions the file has, and how many the diagram has now. */
  incoming: number;
  current: number;
  warnings: string[];
}

/**
 * The process was saved but its decisions were not written (the second commit of "both" failed): the card offers to
 * write them. `run` sends the request again; it is set by the chat, which owns the model call.
 */
export interface DmnOffer {
  steps: RouteDecision[];
  run: () => void;
}

/** Decisions in a DMN document: `decision` elements, whatever the namespace prefix (not `decisionTable`). */
export function countDecisions(xml: string | null | undefined): number {
  if (!xml) return 0;
  const body = xml.replace(/<!--[\s\S]*?-->/g, '');
  return body.match(/<(?:[\w.-]+:)?decision[\s>/]/g)?.length ?? 0;
}

/** The engine the decisions are written for: the process wins, else the stored decisions, else plain DMN. */
export function currentDmnTarget(): ExecutionTarget {
  return useAppStore.getState().richGraph?.target ?? loadDmn()?.target ?? 'none';
}

interface DmnState {
  workspaceOpen: boolean;
  openWorkspace: () => void;
  closeWorkspace: () => void;
  /** The stored document, or null while the diagram has no decisions. */
  xml: string | null;
  target: ExecutionTarget;
  count: number;
  snapshotCount: number;
  /** Re-reads the stored record (after a write that did not come through this store). */
  reload: () => void;
  /** Bumped when the stored document was replaced from outside the editor: the editor imports it again. */
  revision: number;
  /** The view the editor opens after the next replace (a decision id); null for the default view. */
  focusId: string | null;
  /** Stores `xml` as the document and makes the editor show it. False when the write was refused. */
  replaceXml: (xml: string, target: ExecutionTarget, focusId?: string | null) => boolean;
  /** Stores what the editor saved after a change; the editor already shows it. False when refused. */
  commitEdit: (xml: string) => boolean;
  /** The last write was refused (full storage, another tab, a newer build): shown once as a notice. */
  saveFailed: boolean;
  /** The editor reports what it can open. */
  views: DmnViewItem[];
  activeId: string | null;
  canUndo: boolean;
  canRedo: boolean;
  setEditorState: (state: { views: DmnViewItem[]; activeId: string | null; canUndo: boolean; canRedo: boolean }) => void;
  /** What the user picked in the editor, in order; the Assistant shows it as chips and sends it with the request. */
  selected: DmnSelected[];
  setSelected: (selected: DmnSelected[]) => void;
  /** Rule rows the AI wrote or changed in the last change, shown marked until the user edits. */
  changedRules: string[];
  setChangedRules: (ids: string[]) => void;
  /** Set while an editor instance is mounted. */
  api: DmnEditorApi | null;
  setApi: (api: DmnEditorApi | null) => void;
  /** The document could not be opened by dmn-js: the workspace says so instead of an empty card. */
  loadError: string | null;
  setLoadError: (message: string | null) => void;
  offer: DmnOffer | null;
  setOffer: (offer: DmnOffer | null) => void;
  notice: DmnNotice | null;
  setNotice: (notice: Omit<DmnNotice, 'id'> | null) => void;
  removed: DmnRemoved | null;
  setRemoved: (removed: Omit<DmnRemoved, 'id'> | null) => void;
  /** The "Delete all decisions" dialog is open. */
  confirmDelete: boolean;
  setConfirmDelete: (open: boolean) => void;
  pendingImport: PendingDmnImport | null;
  setPendingImport: (pending: PendingDmnImport | null) => void;
}

let noticeId = 0;

export const useDmnStore = create<DmnState>()((set, get) => ({
  workspaceOpen: false,
  openWorkspace: () => set({ workspaceOpen: true }),
  closeWorkspace: () => set({ workspaceOpen: false, loadError: null, changedRules: [] }),
  xml: null,
  target: 'none',
  count: 0,
  snapshotCount: 0,
  reload: () => {
    const record = loadDmn();
    set({
      xml: record?.xml ?? null,
      target: record?.target ?? 'none',
      count: countDecisions(record?.xml),
      snapshotCount: countDmnSnapshots(),
    });
  },
  revision: 0,
  focusId: null,
  replaceXml: (xml, target, focusId = null) => {
    if (!saveDmn(xml, target)) {
      set({ saveFailed: true });
      return false;
    }
    set({
      xml,
      target,
      count: countDecisions(xml),
      snapshotCount: countDmnSnapshots(),
      revision: get().revision + 1,
      focusId,
      changedRules: [],
      saveFailed: false,
      loadError: null,
    });
    return true;
  },
  commitEdit: (xml) => {
    if (!saveDmn(xml, currentDmnTarget())) {
      set({ saveFailed: true });
      return false;
    }
    set({ xml, count: countDecisions(xml), saveFailed: false });
    return true;
  },
  saveFailed: false,
  views: [],
  activeId: null,
  canUndo: false,
  canRedo: false,
  setEditorState: ({ views, activeId, canUndo, canRedo }) => set({ views, activeId, canUndo, canRedo }),
  selected: [],
  // The same items again change nothing: dmn-js reports a selection more often than it changes.
  setSelected: (selected) => {
    if (JSON.stringify(selected) !== JSON.stringify(get().selected)) set({ selected });
  },
  changedRules: [],
  setChangedRules: (changedRules) => set({ changedRules }),
  api: null,
  setApi: (api) => set({ api, ...(api ? {} : { selected: [] }) }),
  loadError: null,
  setLoadError: (loadError) => set({ loadError }),
  offer: null,
  setOffer: (offer) => set({ offer }),
  notice: null,
  setNotice: (notice) => set({ notice: notice ? { ...notice, id: ++noticeId } : null }),
  removed: null,
  setRemoved: (removed) => set({ removed: removed ? { ...removed, id: ++noticeId } : null }),
  confirmDelete: false,
  setConfirmDelete: (confirmDelete) => set({ confirmDelete }),
  pendingImport: null,
  setPendingImport: (pendingImport) => set({ pendingImport }),
}));
