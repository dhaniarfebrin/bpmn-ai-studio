import { createContext, useContext, useRef, useCallback, useMemo, useState } from 'react';
import type { ReactNode, FC } from 'react';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import type { ExecutionTarget } from '@/lib/bpmnModdle';
import type { TargetSwitchBlock } from '@/lib/engineTarget';
import type { RichGraph } from '@/lib/richGraphSchema';

export type BpmnImporter = (xml: string, fileName: string) => Promise<void>;
export type LayoutTidier = () => Promise<void>;
// Rebuilds the modeler for another execution target. Returns the target it had, or null when it already matched.
export type ModelerRetargeter = (target: ExecutionTarget) => ExecutionTarget | null;
// Moves the diagram to another execution target; says why when it did not.
export type TargetChangeResult = { ok: true } | { ok: false; reason: TargetSwitchBlock | 'busy' | 'failed' };
export type TargetChanger = (target: ExecutionTarget) => Promise<TargetChangeResult>;
// Changes the stored graph from outside the chat (the Decision tab links a task to a decision): reads manual canvas
// edits in, applies `patch` (returning the graph itself means no change), renders it again with the shapes where
// they are, and leaves a restore point named `label`. Says why when it did not.
export type GraphPatchResult = { ok: true; changed: boolean } | { ok: false; reason: 'busy' | 'failed' | 'no-diagram' };
export type GraphPatcher = (patch: (graph: RichGraph) => RichGraph, label: string) => Promise<GraphPatchResult>;
// Reads manual canvas edits into the graph and gives new steps their placeholders. `adopt` also stores the edits
// that need no placeholder (and works on a plain diagram), for a view that reads the graph, like the requirements document.
export type PlaceholderSyncer = (options?: { adopt?: boolean }) => Promise<void>;
// Leaves a restore point of the diagram on the canvas, before a reset clears it.
export type ResetSaver = () => Promise<void>;
// File actions of the canvas, run from the top bar. The canvas owns the modeler and the dialogs they open.
export interface CanvasActions {
  openImport: () => void;
  exportBpmn: () => Promise<void>;
  exportSvg: () => Promise<void>;
  exportPng: () => Promise<void>;
  exportFormsZip: () => Promise<void>;
  requestReset: () => void;
}

interface BpmnModelerContextType {
  getModeler: () => BpmnModeler | null;
  setModeler: (modeler: BpmnModeler | null) => void;
  setBpmnImporter: (importer: BpmnImporter | null) => void;
  importBpmnFile: (xml: string, fileName: string) => Promise<void>;
  setLayoutTidier: (tidier: LayoutTidier | null) => void;
  setModelerRetargeter: (retargeter: ModelerRetargeter | null) => void;
  // The canvas moddle only knows the extension package of the target it was built for: callers
  // that load a graph of another target switch first, then fetch the modeler again with getModeler.
  ensureModelerTarget: ModelerRetargeter;
  // Registered by the chat logic, which owns the snapshots; a no-op until then.
  tidyLayout: LayoutTidier;
  setTargetChanger: (changer: TargetChanger | null) => void;
  changeTarget: TargetChanger;
  setPlaceholderSyncer: (syncer: PlaceholderSyncer | null) => void;
  syncPlaceholders: PlaceholderSyncer;
  setGraphPatcher: (patcher: GraphPatcher | null) => void;
  patchGraph: GraphPatcher;
  setResetSaver: (saver: ResetSaver | null) => void;
  saveBeforeReset: ResetSaver;
  setCanvasActions: (actions: CanvasActions | null) => void;
  canvasActions: CanvasActions;
  // True once the (lazy) canvas is mounted and has its modeler: what the top bar's controls need.
  canvasReady: boolean;
}

const IMPORT_POLL_MS = 50;
const IMPORT_WAIT_MS = 10_000;

const BpmnModelerContext = createContext<BpmnModelerContextType | null>(null);

export const BpmnModelerProvider: FC<{ children: ReactNode }> = ({ children }) => {
  const modelerRef = useRef<BpmnModeler | null>(null);
  const importerRef = useRef<BpmnImporter | null>(null);
  const tidierRef = useRef<LayoutTidier | null>(null);
  const retargeterRef = useRef<ModelerRetargeter | null>(null);
  const targetChangerRef = useRef<TargetChanger | null>(null);
  const placeholderSyncerRef = useRef<PlaceholderSyncer | null>(null);
  const graphPatcherRef = useRef<GraphPatcher | null>(null);
  const resetSaverRef = useRef<ResetSaver | null>(null);
  const canvasActionsRef = useRef<CanvasActions | null>(null);

  const getModeler = useCallback(() => modelerRef.current, []);
  
  const setModeler = useCallback((modeler: BpmnModeler | null) => {
    modelerRef.current = modeler;
  }, []);

  const setBpmnImporter = useCallback((importer: BpmnImporter | null) => {
    importerRef.current = importer;
  }, []);

  const setLayoutTidier = useCallback((tidier: LayoutTidier | null) => {
    tidierRef.current = tidier;
  }, []);

  const setModelerRetargeter = useCallback((retargeter: ModelerRetargeter | null) => {
    retargeterRef.current = retargeter;
  }, []);

  const ensureModelerTarget = useCallback<ModelerRetargeter>(
    (target) => retargeterRef.current?.(target) ?? null,
    [],
  );

  const setTargetChanger = useCallback((changer: TargetChanger | null) => {
    targetChangerRef.current = changer;
  }, []);

  const changeTarget = useCallback<TargetChanger>(
    async (target) => (await targetChangerRef.current?.(target)) ?? { ok: false, reason: 'failed' },
    [],
  );

  const setPlaceholderSyncer = useCallback((syncer: PlaceholderSyncer | null) => {
    placeholderSyncerRef.current = syncer;
  }, []);

  const syncPlaceholders = useCallback<PlaceholderSyncer>(async (options) => {
    await placeholderSyncerRef.current?.(options);
  }, []);

  const setGraphPatcher = useCallback((patcher: GraphPatcher | null) => {
    graphPatcherRef.current = patcher;
  }, []);

  const patchGraph = useCallback<GraphPatcher>(
    async (patch, label) => (await graphPatcherRef.current?.(patch, label)) ?? { ok: false, reason: 'failed' },
    [],
  );

  const setResetSaver = useCallback((saver: ResetSaver | null) => {
    resetSaverRef.current = saver;
  }, []);

  const saveBeforeReset = useCallback<ResetSaver>(async () => {
    await resetSaverRef.current?.();
  }, []);

  const [canvasReady, setCanvasReady] = useState(false);
  const setCanvasActions = useCallback((actions: CanvasActions | null) => {
    canvasActionsRef.current = actions;
    setCanvasReady(actions !== null);
  }, []);

  const canvasActions = useMemo<CanvasActions>(
    () => ({
      openImport: () => canvasActionsRef.current?.openImport(),
      exportBpmn: async () => void (await canvasActionsRef.current?.exportBpmn()),
      exportSvg: async () => void (await canvasActionsRef.current?.exportSvg()),
      exportPng: async () => void (await canvasActionsRef.current?.exportPng()),
      exportFormsZip: async () => void (await canvasActionsRef.current?.exportFormsZip()),
      requestReset: () => canvasActionsRef.current?.requestReset(),
    }),
    [],
  );

  const tidyLayout = useCallback(async () => {
    await tidierRef.current?.();
  }, []);

  const importBpmnFile = useCallback(async (xml: string, fileName: string) => {
    // The importer registers early, the lazy canvas sets the modeler later: wait for both.
    for (let waited = 0; !(importerRef.current && modelerRef.current); waited += IMPORT_POLL_MS) {
      if (waited >= IMPORT_WAIT_MS) throw new Error('BPMN importer is not ready');
      await new Promise((resolve) => setTimeout(resolve, IMPORT_POLL_MS));
    }
    await importerRef.current(xml, fileName);
  }, []);

  const value = useMemo(
    () => ({
      getModeler,
      setModeler,
      setBpmnImporter,
      importBpmnFile,
      setLayoutTidier,
      tidyLayout,
      setModelerRetargeter,
      ensureModelerTarget,
      setTargetChanger,
      changeTarget,
      setPlaceholderSyncer,
      syncPlaceholders,
      setGraphPatcher,
      patchGraph,
      setResetSaver,
      saveBeforeReset,
      setCanvasActions,
      canvasActions,
      canvasReady,
    }),
    [
      getModeler,
      setModeler,
      setBpmnImporter,
      importBpmnFile,
      setLayoutTidier,
      tidyLayout,
      setModelerRetargeter,
      ensureModelerTarget,
      setTargetChanger,
      changeTarget,
      setPlaceholderSyncer,
      syncPlaceholders,
      setGraphPatcher,
      patchGraph,
      setResetSaver,
      saveBeforeReset,
      setCanvasActions,
      canvasActions,
      canvasReady,
    ],
  );

  return (
    <BpmnModelerContext.Provider value={value}>
      {children}
    </BpmnModelerContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export function useBpmnModeler(): BpmnModelerContextType {
  const ctx = useContext(BpmnModelerContext);
  if (!ctx) {
    throw new Error('useBpmnModeler must be used within <BpmnModelerProvider>');
  }
  return ctx;
}
