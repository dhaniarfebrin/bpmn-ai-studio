import { createContext, useContext, useRef, useCallback, useMemo } from 'react';
import type { ReactNode, FC } from 'react';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import type { ExecutionTarget } from '@/lib/bpmnModdle';
import type { TargetSwitchBlock } from '@/lib/engineTarget';

export type BpmnImporter = (xml: string, fileName: string) => Promise<void>;
export type LayoutTidier = () => Promise<void>;
// Rebuilds the modeler for another execution target. Returns the target it had, or null when it already matched.
export type ModelerRetargeter = (target: ExecutionTarget) => ExecutionTarget | null;
// Moves the diagram to another execution target; says why when it did not.
export type TargetChangeResult = { ok: true } | { ok: false; reason: TargetSwitchBlock | 'busy' | 'failed' };
export type TargetChanger = (target: ExecutionTarget) => Promise<TargetChangeResult>;
// Reads manual canvas edits into the graph and gives new steps their placeholders.
export type PlaceholderSyncer = () => Promise<void>;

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

  const syncPlaceholders = useCallback<PlaceholderSyncer>(async () => {
    await placeholderSyncerRef.current?.();
  }, []);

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
