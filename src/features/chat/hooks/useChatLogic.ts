import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
  analyzeRichGraph,
  determineIntent,
  editRichGraph,
  explainRichGraph,
  proposeGraphOps,
  repairRichGraph,
} from '@/lib/llmTransport';
import { useAppStore } from '@/store/useAppStore';
import { getAdapter } from '@/lib/providers';
import { fallbackModels } from '@/lib/providerModels';
import { useBpmnModeler } from '@/features/bpmn/BpmnModelerContext';
import { applyGraphOps } from '@/lib/applyGraphOps';
import { diffGraphs, sameContainers, type GraphOp } from '@/lib/graphDiff';
import { graphToXml } from '@/lib/graphToXml';
import { validateBpmnXml } from '@/lib/bpmnValidate';
import type { ModdleLike } from '@/lib/bpmnValidate';
import { autoLayoutXml } from '@/lib/autoLayout';
import { validateLayoutXml } from '@/lib/layoutValidate';
import type { LayoutValidation } from '@/lib/layoutValidate';
import { richGraphToRenderGraph } from '@/lib/richGraphToRender';
import { normalizeRichGraph } from '@/lib/richGraphNormalize';
import { alignContainerIds } from '@/lib/containerIds';
import { applyGraphEditPlan } from '@/lib/richGraphOps';
import { validateGraphSemantics } from '@/lib/semanticValidate';
import { BpmnImportError, importBpmnXml, type BpmnImportResult } from '@/lib/bpmnImport';
import type { RichGraph } from '@/lib/richGraphSchema';
import { appendEditEntry } from '@/lib/richGraphStorage';
import { recordDiagnostic } from '@/lib/diagnostics';
import {
  clearCanvasDraft,
  loadCanvasDraft,
  markProgrammaticCanvasXml,
  saveCanvasDraftIfManual,
} from '@/lib/canvasDraftStorage';
import {
  countGraphSnapshots,
  getLatestGraphSnapshot,
  pushGraphSnapshot,
  removeLatestGraphSnapshot,
} from '@/lib/graphSnapshotStorage';
import type { ChatMessage, CompletionNotice } from '../types';
import type { ConfirmRequest } from '../components/ConfirmDialog';
import { loadChatMessages, saveChatMessages } from '../chatHistoryStorage';

// bpmn-moddle parse messages mean the XML cannot be imported at all. Every other
// validator message is advisory, so the import must still be attempted.
const PARSE_ERROR_RE = /unparsable|failed to parse|line:\s*\d+/i;

const AUTO_LAYOUT_ENABLED = import.meta.env.VITE_AUTO_LAYOUT !== 'false';
const OPS_EDIT_ENABLED = import.meta.env.VITE_OPS_EDIT !== 'false';

const QUESTION_RE =
  /\b(what|why|how|explain|describe|who|when|where|which|apa|mengapa|kenapa|bagaimana|jelaskan|siapa|kapan|di mana)\b/i;

function looksLikeQuestion(prompt: string): boolean {
  return prompt.includes('?') || QUESTION_RE.test(prompt);
}

function summarizeOps(ops: GraphOp[]): string {
  const count = (kind: GraphOp['kind']) => ops.filter((op) => op.kind === kind).length;
  const parts: string[] = [];
  const created = count('create-element');
  const removed = count('remove-element');
  const updated = count('update-element');
  const flowChanges = count('create-flow') + count('remove-flow') + count('update-flow');
  if (created) parts.push(`${created} elements added`);
  if (removed) parts.push(`${removed} elements removed`);
  if (updated) parts.push(`${updated} elements updated`);
  if (flowChanges) parts.push(`${flowChanges} flow changes`);
  return parts.join(', ') || 'metadata-only change';
}

function describeOps(prev: RichGraph, next: RichGraph, ops: GraphOp[]): string[] {
  const prevById = new Map(prev.elements.map((element) => [element.id, element] as const));
  const nextById = new Map(next.elements.map((element) => [element.id, element] as const));
  const label = (element: { type: string; id: string; name: string } | undefined) =>
    element
      ? `${element.type.replace('bpmn:', '')} "${element.name || element.id}"`
      : 'element';
  const details: string[] = [];

  // Pools and lanes are outside GraphOp. A structural review must name them,
  // otherwise a lane-only change looks like an unrelated element update.
  const prevPools = new Map((prev.pools ?? []).map((pool) => [pool.id, pool] as const));
  const nextPools = new Map((next.pools ?? []).map((pool) => [pool.id, pool] as const));
  for (const pool of nextPools.values()) {
    if (!prevPools.has(pool.id)) details.push(`Added pool "${pool.name}"`);
  }
  for (const pool of prevPools.values()) {
    if (!nextPools.has(pool.id)) details.push(`Removed pool "${pool.name}"`);
  }
  const prevLanes = new Map((prev.lanes ?? []).map((lane) => [lane.id, lane] as const));
  const nextLanes = new Map((next.lanes ?? []).map((lane) => [lane.id, lane] as const));
  for (const lane of nextLanes.values()) {
    const previous = prevLanes.get(lane.id);
    if (!previous) details.push(`Added lane "${lane.name}"`);
    else if (previous.name !== lane.name) details.push(`Renamed lane "${previous.name}" to "${lane.name}"`);
  }
  for (const lane of prevLanes.values()) {
    if (!nextLanes.has(lane.id)) details.push(`Removed lane "${lane.name}"`);
  }
  if (prev.process.kind !== next.process.kind) {
    details.push(`Changed process kind to ${next.process.kind}`);
  }

  for (const op of ops) {
    if (op.kind === 'create-element') details.push(`Added ${label(op.element)}`);
    else if (op.kind === 'remove-element') details.push(`Removed ${label(prevById.get(op.id))}`);
    else if (op.kind === 'update-element') details.push(`Updated ${label(nextById.get(op.id))}`);
    else if (op.kind === 'create-flow') details.push(`Added flow ${op.flow.id}`);
    else if (op.kind === 'remove-flow') details.push(`Removed flow ${op.id}`);
    else if (op.kind === 'update-flow') details.push(`Updated flow ${op.id}`);
  }
  const MAX = 8;
  return details.length > MAX
    ? [...details.slice(0, MAX), `+${details.length - MAX} more changes`]
    : details;
}

type ConnectionElement = {
  id: string;
  waypoints: unknown[];
  di?: { waypoint?: unknown };
};
type ElementRegistryLike = { getAll: () => unknown[] };
type ModelingLike = { layoutConnection: (connection: ConnectionElement) => void };
type CommandStackLike = { clear: () => void };

type ModelerLike = {
  importXML: (xml: string) => Promise<unknown>;
  saveXML: (opts?: { format?: boolean }) => Promise<{ xml?: string }>;
  get: (name: string) => unknown;
};

// Serializes the live canvas; a failed save must not block the chat flow.
async function readXml(modeler: unknown): Promise<string | null> {
  try {
    const { xml } = await (modeler as ModelerLike).saveXML({ format: true });
    return xml ?? null;
  } catch {
    return null;
  }
}

// bpmn-js service locator is untyped; each call names the shape it expects.
function service<T>(modeler: ModelerLike, name: string): T {
  return modeler.get(name) as T;
}

function isConnection(el: unknown): el is ConnectionElement {
  return (
    typeof el === 'object' &&
    el !== null &&
    'waypoints' in el &&
    Array.isArray(el.waypoints) &&
    'id' in el &&
    typeof el.id === 'string'
  );
}

// Fallback for edges that arrive without waypoints; auto-layout output already
// carries them, so those connections are skipped below.
function layoutConnections(modeler: ModelerLike): void {
  const connections = service<ElementRegistryLike>(modeler, 'elementRegistry')
    .getAll()
    .filter(isConnection)
    .sort((a, b) => a.id.localeCompare(b.id));
  if (connections.length === 0) return;

  const modeling = service<ModelingLike>(modeler, 'modeling');
  for (const connection of connections) {
    // The importer invents a mid-to-mid route when the XML has no edge
    // waypoints; only those connections need real routing.
    const diWaypoints = connection.di?.waypoint;
    if (Array.isArray(diWaypoints) && diWaypoints.length >= 2) continue;
    try {
      modeling.layoutConnection(connection);
    } catch {
      // A single unroutable connection must not abort the rest.
    }
  }
  service<CommandStackLike>(modeler, 'commandStack').clear();
}

type ShapePosition = { x: number; y: number };
type LayoutShape = { id?: string; type?: string; x?: number; y?: number; parent?: { type?: string } };

function captureCanvasPositions(modeler: unknown): Map<string, ShapePosition> {
  const positions = new Map<string, ShapePosition>();
  try {
    const registry = (
      modeler as { get: (name: string) => { getAll: () => unknown[] } }
    ).get('elementRegistry');
    for (const raw of registry.getAll()) {
      const shape = raw as LayoutShape;
      if (!shape.id || shape.type === 'label' || shape.type === 'bpmn:BoundaryEvent') continue;
      if (shape.type === 'bpmn:Lane' || shape.type === 'bpmn:Participant') continue;
      if (shape.type === 'bpmn:SubProcess' || shape.type === 'bpmn:Transaction') continue;
      if (typeof shape.x !== 'number' || typeof shape.y !== 'number') continue;
      positions.set(shape.id, { x: shape.x, y: shape.y });
    }
  } catch {
    return new Map();
  }
  return positions;
}

function restoreCanvasPositions(modeler: unknown, positions: Map<string, ShapePosition>): void {
  if (positions.size === 0) return;
  try {
    const m = modeler as {
      get: (name: string) => unknown;
    };
    const registry = m.get('elementRegistry') as {
      get: (id: string) => LayoutShape | undefined;
      getAll: () => unknown[];
    };
    const modeling = m.get('modeling') as {
      moveElements: (elements: unknown[], delta: { x: number; y: number }) => void;
      layoutConnection: (connection: unknown) => void;
    };
    for (const [id, saved] of positions) {
      const shape = registry.get(id);
      if (!shape || typeof shape.x !== 'number' || typeof shape.y !== 'number') continue;
      const dx = saved.x - shape.x;
      const dy = saved.y - shape.y;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      modeling.moveElements([shape], { x: dx, y: dy });
    }
    for (const raw of registry.getAll()) {
      if (!isConnection(raw)) continue;
      try {
        modeling.layoutConnection(raw);
      } catch {
        // One unroutable edge must not block the restore.
      }
    }
    (m.get('canvas') as { zoom: (v: string, f?: string) => void }).zoom('fit-viewport', 'auto');
  } catch {
    // Position restore is best-effort; the graph itself is already valid.
  }
}

// Fail open: a broken validator must never block rendering.
async function validateXml(
  m: ModelerLike,
  xml: string,
): Promise<{ warnings: string[]; parseError: string | null }> {
  try {
    const validation = await validateBpmnXml(xml, service<ModdleLike>(m, 'moddle'));
    return {
      warnings: validation.warnings,
      parseError: validation.ok
        ? null
        : (validation.warnings.find((warning) => PARSE_ERROR_RE.test(warning)) ?? null),
    };
  } catch {
    return { warnings: [], parseError: null };
  }
}

async function renderToModeler(modeler: unknown, graph: RichGraph): Promise<void> {
  // Normalize once so the semantic checks see repaired ids/lanes/subprocess
  // parents, then reuse that graph for the deterministic renderer.
  const normalizedResult = normalizeRichGraph(graph);
  const { graph: normalized } = normalizedResult;
  const normalizeWarnings = normalizedResult.warnings.map((warning) => warning.message);
  const semanticIssues = validateGraphSemantics(normalized);
  const semanticWarnings = semanticIssues
    .filter((issue) => issue.severity === 'warning')
    .map((issue) => `Semantic: ${issue.message}`);
  const semanticErrors = semanticIssues.filter((issue) => issue.severity === 'error');
  const { setBpmnImportWarnings } = useAppStore.getState();

  if (semanticErrors.length > 0) {
    setBpmnImportWarnings([
      ...semanticWarnings,
      ...semanticErrors.map((issue) => `Semantic: ${issue.message}`),
    ]);
    throw new Error(
      `Semantic validation failed: ${semanticErrors.map((issue) => issue.message).join('; ')}`,
    );
  }

  const baseXml = graphToXml(richGraphToRenderGraph(normalized));
  // Callers pass the bpmn-js Modeler from context; only these members are used.
  const m = modeler as ModelerLike;

  const layoutWarnings: string[] = [...normalizeWarnings, ...semanticWarnings];
  let xml = baseXml;
  let laidOut = false;

  if (AUTO_LAYOUT_ENABLED) {
    const layout = await autoLayoutXml(baseXml);
    if (!layout.ok) {
      layoutWarnings.push(`Auto-layout fallback: ${layout.error}`);
    } else {
      let check: LayoutValidation;
      try {
        check = await validateLayoutXml(layout.xml);
      } catch (err) {
        check = {
          ok: false,
          issues: [
            {
              code: 'validator-crash',
              message: err instanceof Error ? err.message : String(err),
            },
          ],
        };
      }
      if (check.ok) {
        xml = layout.xml;
        laidOut = true;
        layoutWarnings.push(...layout.warnings);
      } else {
        layoutWarnings.push(
          `Auto-layout fallback: ${check.issues[0]?.message ?? 'layout validation failed'}`,
        );
      }
    }
  }

  let { warnings, parseError } = await validateXml(m, xml);

  if (parseError && laidOut) {
    layoutWarnings.push('Auto-layout fallback: laid-out XML could not be parsed');
    xml = baseXml;
    ({ warnings, parseError } = await validateXml(m, xml));
  }

  const combinedWarnings = [...layoutWarnings, ...warnings];
  if (layoutWarnings.length > 0) {
    recordDiagnostic('warn', 'Diagram rendered with warnings', layoutWarnings.join('; '));
  }
  if (parseError) {
    setBpmnImportWarnings(combinedWarnings);
    throw new Error(parseError);
  }

  await m.importXML(xml);
  layoutConnections(m);
  service<{ zoom: (v: string, f?: string) => void }>(m, 'canvas').zoom('fit-viewport', 'auto');
  setBpmnImportWarnings(combinedWarnings);
  markProgrammaticCanvasXml(await readXml(m));
}

export function useChatLogic() {
  const [messages, setMessages] = useState<ChatMessage[]>(loadChatMessages);
  const [input, setInput] = useState('');
  const [selectedModel, setSelectedModel] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [lastFailedInput, setLastFailedInput] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [snapshotCount, setSnapshotCount] = useState(() => countGraphSnapshots());
  const [canRedo, setCanRedo] = useState(false);
  // One restored-from state is enough to undo a restore.
  const redoRef = useRef<{ graph: RichGraph; xml: string | null; label: string } | null>(null);
  const [completion, setCompletion] = useState<CompletionNotice | null>(null);
  const completionIdRef = useRef(0);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const confirmResolverRef = useRef<((confirmed: boolean) => void) | null>(null);
  const confirmIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const notifyCompletion = useCallback(
    (notice: Omit<CompletionNotice, 'id'>) => {
      completionIdRef.current += 1;
      setCompletion({ ...notice, id: completionIdRef.current });
    },
    [],
  );

  const dismissCompletion = useCallback(() => setCompletion(null), []);

  const updateMessages = useCallback((updater: (prev: ChatMessage[]) => ChatMessage[]) => {
    setMessages((prev) => {
      const next = updater(prev);
      saveChatMessages(next);
      return next;
    });
  }, []);

  const requestConfirmation = useCallback(
    (request: Omit<ConfirmRequest, 'id'>) =>
      new Promise<boolean>((resolve) => {
        confirmResolverRef.current?.(false);
        confirmIdRef.current += 1;
        confirmResolverRef.current = resolve;
        setConfirmRequest({ ...request, id: `confirm-${confirmIdRef.current}` });
      }),
    [],
  );

  const resolveConfirmation = useCallback((confirmed: boolean) => {
    const resolve = confirmResolverRef.current;
    confirmResolverRef.current = null;
    setConfirmRequest(null);
    resolve?.(confirmed);
  }, []);

  useEffect(
    () => () => {
      confirmResolverRef.current?.(false);
      confirmResolverRef.current = null;
    },
    [],
  );

  const { getModeler, setBpmnImporter } = useBpmnModeler();
  // The graph the canvas currently shows; only updated when the modeler is in sync.
  const appliedGraphRef = useRef<RichGraph | null>(null);
  // XML last written by us; a mismatch means the user edited the canvas manually.
  const appliedXmlRef = useRef<string | null>(null);

  const isConfigured = useAppStore((state) => state.isConfigured);
  const provider = useAppStore((state) => state.provider);
  const storedModels = useAppStore((state) => state.availableModels);
  const routerModels = useAppStore((state) => state.routerModels);
  const richGraph = useAppStore((state) => state.richGraph);
  const setRichGraph = useAppStore((state) => state.setRichGraph);

  const saveSnapshot = useCallback(
    async (modeler: unknown, graph: RichGraph | null, label: string) => {
      if (!modeler || !graph) return;
      const xml = await readXml(modeler);
      if (!xml) return;
      setSnapshotCount(pushGraphSnapshot({ graph, xml, label }));
    },
    [],
  );

  const currentAdapter = useMemo(() => getAdapter(provider), [provider]);

  const availableModels = useMemo(() => {
    if (provider === 'router') return routerModels;
    return storedModels.length > 0 ? storedModels : fallbackModels[provider];
  }, [provider, storedModels, routerModels]);

  // DeepSeek presets are fixed, so only the fetchable providers can be stale.
  const modelsFromFallback =
    storedModels.length === 0 &&
    (provider === 'openai' || provider === 'anthropic' || provider === 'gemini');

  // Prefer the provider's freshly fetched list over a hardcoded model id that
  // may already be retired.
  const defaultModel = useMemo(
    () => availableModels[0]?.id ?? currentAdapter.defaultModel,
    [availableModels, currentAdapter],
  );

  // Do not keep a model id from another provider in the prompt; fall back to
  // the provider's default instead of sending an incompatible model.
  const effectiveSelectedModel = availableModels.some((model) => model.id === selectedModel)
    ? selectedModel
    : '';

  // Boot-time: render persisted richGraph into modeler once available.
  useEffect(() => {
    if (!richGraph) return;
    let cancelled = false;
    const waitForModeler = async () => {
      // Modeler may not be ready on first tick.
      for (let i = 0; i < 20 && !cancelled; i++) {
        const modeler = getModeler();
        if (modeler) return modeler;
        await new Promise((r) => setTimeout(r, 50));
      }
      return null;
    };
    const tryRender = async () => {
      // A StrictMode remount destroys the first modeler mid-import; retry on
      // whatever modeler is current instead of leaving an empty canvas.
      for (let attempt = 0; attempt < 3 && !cancelled; attempt++) {
        const modeler = await waitForModeler();
        if (!modeler || cancelled) return;
        try {
          const draftXml = loadCanvasDraft(richGraph.meta.updatedAt);
          await renderToModeler(modeler, richGraph);
          let baselineXml = await readXml(modeler);

          // The canonical render is the app-written baseline. Restoring the
          // draft on top keeps manual geometry while dirty detection still
          // compares against this baseline.
          if (draftXml && draftXml !== baselineXml) {
            try {
              await modeler.importXML(draftXml);
              service<{ zoom: (v: string, f?: string) => void }>(modeler, 'canvas').zoom(
                'fit-viewport',
                'auto',
              );
            } catch {
              clearCanvasDraft();
              await renderToModeler(modeler, richGraph);
              baselineXml = await readXml(modeler);
            }
          }

          appliedGraphRef.current = richGraph;
          appliedXmlRef.current = baselineXml;
          return;
        } catch (err) {
          console.warn('Failed to render persisted RichGraph:', err);
          await new Promise((r) => setTimeout(r, 100));
        }
      }
    };
    void tryRender();
    return () => {
      cancelled = true;
    };
    // Only run on mount — persisted state loaded once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRetry = () => {
    if (!lastFailedInput) return;
    setInput(lastFailedInput);
    setLastFailedInput(null);
    setRenderError(null);
  };

  const importBpmn = useCallback(
    async (xml: string, fileName: string) => {
      const modeler = getModeler();
      if (!modeler) throw new Error('Canvas is not ready');

      setError(null);
      setRenderError(null);
      setLastFailedInput(null);
      setCompletion(null);
      useAppStore.getState().setBpmnImportWarnings([]);

      let imported: BpmnImportResult;
      try {
        imported = await importBpmnXml(xml, fileName);
      } catch (err) {
        const details =
          err instanceof BpmnImportError
            ? err.issues.join('; ')
            : err instanceof Error
              ? err.message
              : String(err);
        recordDiagnostic('error', `BPMN import failed: ${fileName}`, details);
        setRenderError(`Import failed: ${details}`);
        throw err;
      }

      const liveXml = await readXml(modeler);
      const previousXml = appliedXmlRef.current;
      if (previousXml && liveXml && liveXml !== previousXml) {
        const ok = await requestConfirmation({
          title: 'Discard manual canvas edits?',
          description: `Importing ${fileName} will replace the current diagram and any manual edits.`,
          details: ['The file itself is not modified. This only replaces the canvas and stored graph.'],
          confirmLabel: 'Discard and import',
          cancelLabel: 'Keep current diagram',
          destructive: true,
        });
        if (!ok) throw new Error('Import cancelled. Manual canvas edits were kept.');
      }

      await saveSnapshot(modeler, appliedGraphRef.current, `Before importing ${fileName}`);

      try {
        await renderToModeler(modeler, imported.graph);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setRenderError(`Failed to import ${fileName}: ${message}`);
        throw err;
      }

      appliedGraphRef.current = imported.graph;
      appliedXmlRef.current = await readXml(modeler);
      redoRef.current = null;
      setCanRedo(false);
      setRichGraph(imported.graph);
      clearCanvasDraft();

      const skippedSummary = imported.skipped.length
        ? `Skipped ${imported.skipped.length}: ${imported.skipped.slice(0, 3).join('; ')}${
            imported.skipped.length > 3 ? '; …' : ''
          }`
        : '';
      const summary = [
        `Imported ${fileName}: ${imported.graph.elements.length} elements, ${imported.graph.flows.length} flows.`,
        ...imported.warnings,
        skippedSummary,
      ]
        .filter(Boolean)
        .join(' ');

      if (imported.skipped.length > 0) {
        const { bpmnImportWarnings, setBpmnImportWarnings } = useAppStore.getState();
        setBpmnImportWarnings([
          ...bpmnImportWarnings,
          ...imported.skipped.map((entry) => `Skipped: ${entry}`),
        ]);
      }

      updateMessages((prev) => [
        ...prev,
        { role: 'assistant', display: summary, payload: summary },
      ]);
      notifyCompletion({
        kind: 'import',
        title: imported.skipped.length > 0 ? 'BPMN imported with skipped items' : 'BPMN imported',
        detail: summary,
      });
    },
    [getModeler, notifyCompletion, requestConfirmation, saveSnapshot, setRichGraph, updateMessages],
  );

  useEffect(() => {
    setBpmnImporter(importBpmn);
    return () => setBpmnImporter(null);
  }, [importBpmn, setBpmnImporter]);

  const onSubmit = async (onFocusInput?: () => void) => {
    if (!input.trim() || !isConfigured || isLoading) return;

    const modeler = getModeler();
    const prompt = input.trim();

    const userMessage: ChatMessage = { role: 'user', display: prompt, payload: prompt };
    updateMessages((prev) => [...prev, userMessage]);
    setInput('');
    setIsLoading(true);
    setError(null);
    setRenderError(null);
    setCompletion(null);
    useAppStore.getState().setBpmnImportWarnings([]);
    setProgress('0s');

    const controller = new AbortController();
    abortRef.current = controller;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setProgress(`${Math.floor((Date.now() - startedAt) / 1000)}s`);
    }, 1000);

    try {
      const modelToUse = effectiveSelectedModel.trim() || defaultModel;
      if (provider === 'router' && !modelToUse) {
        setRenderError('Select a model in the dropdown or add one in Settings.');
        setIsLoading(false);
        return;
      }

      // Manual canvas edits exist only as XML. Re-import the live canvas so the
      // model edits what the user sees, and so a later save keeps those edits.
      let baseGraph: RichGraph | null = richGraph;
      if (modeler && richGraph && appliedXmlRef.current) {
        const liveXml = await readXml(modeler);
        if (liveXml && liveXml !== appliedXmlRef.current) {
          try {
            const live = await importBpmnXml(liveXml, 'canvas.bpmn');
            const aligned = alignContainerIds(live.graph, richGraph);
            baseGraph = aligned;
            // appliedXmlRef stays on the app-written baseline so a destructive
            // fallback still warns about manual geometry.
            appliedGraphRef.current = aligned;
            if (live.skipped.length > 0) {
              const { bpmnImportWarnings, setBpmnImportWarnings } = useAppStore.getState();
              setBpmnImportWarnings([
                ...bpmnImportWarnings,
                `Manual canvas items outside the supported subset stay out of the AI context: ${live.skipped
                  .slice(0, 3)
                  .join('; ')}`,
              ]);
              recordDiagnostic(
                'warn',
                'Manual canvas sync skipped items',
                live.skipped.join('; '),
              );
            }
          } catch (err) {
            recordDiagnostic(
              'warn',
              'Manual canvas sync failed',
              err instanceof Error ? err.message : String(err),
            );
          }
        }
      }

      // Questions about an existing diagram should not mutate it. Only route
      // question-shaped prompts through the classifier, so edit commands keep
      // their single model call.
      let intent: 'modify' | 'talk' = 'modify';
      if (baseGraph && looksLikeQuestion(prompt)) {
        try {
          intent = await determineIntent(prompt, baseGraph, modelToUse, {
            signal: controller.signal,
          });
        } catch (err) {
          if (controller.signal.aborted) throw err;
          // Router failure must not block the edit path.
        }
      }
      if (intent === 'talk' && baseGraph) {
        const answer = await explainRichGraph(baseGraph, prompt, modelToUse, {
          signal: controller.signal,
        });
        updateMessages((prev) => [
          ...prev,
          { role: 'assistant', display: answer, payload: answer },
        ]);
        notifyCompletion({ kind: 'answer', title: 'Answer ready', detail: answer });
        return;
      }

      const fullEdit = () =>
        editRichGraph(baseGraph as RichGraph, prompt, modelToUse, {
          signal: controller.signal,
        });

      let result: RichGraph;
      if (!baseGraph) {
        result = await analyzeRichGraph(prompt, modelToUse, { signal: controller.signal });
      } else if (OPS_EDIT_ENABLED) {
        try {
          const plan = await proposeGraphOps(baseGraph, prompt, modelToUse, {
            signal: controller.signal,
          });
          result = plan.needsFullGraph
            ? await fullEdit()
            : applyGraphEditPlan(baseGraph, plan);
        } catch (err) {
          if (controller.signal.aborted) throw err;
          // Invalid ops, a structural request or a provider failure falls back
          // to the full-state edit path. The plan is never partially applied.
          result = await fullEdit();
        }
      } else {
        result = await fullEdit();
      }

      // One bounded repair pass when deterministic validation would block the
      // render. The error text is fed back verbatim; a second failure falls
      // through to the normal blocker so the user sees the real issue.
      const semanticErrors = validateGraphSemantics(normalizeRichGraph(result).graph).filter(
        (issue) => issue.severity === 'error',
      );
      if (semanticErrors.length > 0) {
        setProgress('fixing semantic errors...');
        try {
          result = await repairRichGraph(
            result,
            semanticErrors.map((issue) => issue.message),
            prompt,
            modelToUse,
            { signal: controller.signal },
          );
        } catch (err) {
          if (controller.signal.aborted) throw err;
          // Keep the original result; renderToModeler will show the errors.
        }
      }

      // Re-normalize after the repair pass: an incremental apply must never
      // bypass the semantic blocker, and its warnings must stay visible.
      const finalNormalized = normalizeRichGraph(result);
      const finalIssues = validateGraphSemantics(finalNormalized.graph);
      const semanticBlocked = finalIssues.some((issue) => issue.severity === 'error');
      const syncWarnings = [
        ...finalNormalized.warnings.map((warning) => warning.message),
        ...finalIssues
          .filter((issue) => issue.severity === 'warning')
          .map((issue) => `Semantic: ${issue.message}`),
      ];

      // Local approval gate for structural changes. Property-only edits stay
      // frictionless; anything that adds/removes/reconnects asks first.
      const previousGraph = appliedGraphRef.current;
      if (previousGraph) {
        const preview = diffGraphs(previousGraph, result);
        if (preview.structural && preview.ops.length > 0) {
          const ok = await requestConfirmation({
            title: 'Apply structural change?',
            description: `This change adds, removes or reconnects diagram elements (${summarizeOps(preview.ops)}).`,
            details: describeOps(previousGraph, result, preview.ops),
            confirmLabel: 'Apply change',
            cancelLabel: 'Keep current diagram',
          });
          if (!ok) {
            updateMessages((prev) => [
              ...prev,
              {
                role: 'assistant',
                display: 'Structural change discarded. The diagram was not modified.',
                payload: 'Structural change discarded. The diagram was not modified.',
              },
            ]);
            return;
          }
        }
      }

      const pendingOps = previousGraph ? diffGraphs(previousGraph, result).ops : [];
      if (modeler && previousGraph && pendingOps.length > 0) {
        await saveSnapshot(modeler, previousGraph, prompt);
      }

      let synced = false;
      let canvasReplaced = false;
      let incrementalApplied = false;
      if (modeler) {
        const prevGraph = appliedGraphRef.current;
        if (prevGraph) {
          const { ops } = diffGraphs(prevGraph, result);
          if (ops.length === 0) {
            synced = true;
          } else if (
            !semanticBlocked &&
            (ops.every((op) => op.kind === 'update-element') || sameContainers(prevGraph, result))
          ) {
            // Replay supported element/flow ops in place. Pool/lane changes are
            // excluded, and applyGraphOps still returns false for unsupported
            // cases; those fall back to import.
            synced = applyGraphOps(modeler, prevGraph, result, ops);
            if (synced) {
              incrementalApplied = true;
              markProgrammaticCanvasXml(await readXml(modeler));
              canvasReplaced = true;
            }
          }
        }
        if (!synced) {
          const liveXml = await readXml(modeler);
          const prevXml = appliedXmlRef.current;
          const discardConfirm = prevXml !== null && liveXml !== null && liveXml !== prevXml;
          const preservePositions = prevGraph !== null && sameContainers(prevGraph, result);
          if (discardConfirm) {
            const ok = await requestConfirmation({
              title: preservePositions ? 'Preserve manual positions?' : 'Discard manual canvas edits?',
              description: preservePositions
                ? 'The canvas contains manual edits. Rebuilding will keep manual element positions but may replace other manual changes.'
                : 'The canvas contains edits that were not produced by the assistant. Rebuilding from the AI response will replace them.',
              details: preservePositions
                ? ['Positions of existing elements are kept. Manually added elements or property edits may be replaced.']
                : ['Manual edits cannot be recovered after this point.'],
              confirmLabel: preservePositions ? 'Apply and preserve positions' : 'Discard and apply',
              cancelLabel: 'Keep manual edits',
              destructive: !preservePositions,
            });
            if (!ok) {
              setRenderError('Manual canvas edits were kept. Re-run the prompt to overwrite them.');
              setLastFailedInput(prompt);
              return;
            }
          }
          const savedPositions = preservePositions
            ? captureCanvasPositions(modeler)
            : new Map<string, ShapePosition>();
          try {
            await renderToModeler(modeler, result);
            restoreCanvasPositions(modeler, savedPositions);
            synced = true;
            canvasReplaced = true;
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            setRenderError(`Failed to render diagram: ${msg}`);
            setLastFailedInput(prompt);
          }
        }
      } else {
        // No canvas to sync; the persisted graph is still the source of truth.
        synced = true;
      }

      if (synced) {
        if (canvasReplaced) {
          appliedGraphRef.current = result;
          if (modeler) {
            const lastXml = await readXml(modeler);
            if (lastXml) appliedXmlRef.current = lastXml;
          }
        }
        // Base the history on what the app already has: the model's own
        // editHistory is advisory and may shrink between rounds.
        const history = baseGraph?.meta.editHistory ?? result.meta.editHistory;
        const nextGraph = appendEditEntry(
          { ...result, meta: { ...result.meta, editHistory: history } },
          {
            timestamp: new Date().toISOString(),
            prompt,
            summary: result.description,
          },
        );
        setRichGraph(nextGraph);

        if (incrementalApplied && syncWarnings.length > 0) {
          const { bpmnImportWarnings, setBpmnImportWarnings } = useAppStore.getState();
          setBpmnImportWarnings([
            ...bpmnImportWarnings,
            ...syncWarnings.filter((warning) => !bpmnImportWarnings.includes(warning)),
          ]);
        }

        if (canvasReplaced) {
          clearCanvasDraft();
        } else if (modeler) {
          // A no-op edit must not invalidate a manual draft by advancing the
          // graph revision, so rebase the draft on the new revision.
          const lastXml = await readXml(modeler);
          if (lastXml) saveCanvasDraftIfManual(lastXml, nextGraph.meta.updatedAt);
        }

        // A new applied edit makes the restore-undo state stale.
        redoRef.current = null;
        setCanRedo(false);
        updateMessages((prev) => [
          ...prev,
          { role: 'assistant', display: result.description, payload: result.description },
        ]);
        notifyCompletion({
          kind: baseGraph ? 'diagram-updated' : 'diagram-generated',
          title: baseGraph ? 'BPMN diagram updated' : 'BPMN diagram generated',
          detail: result.description,
        });
      }
    } catch (err) {
      // A cancel is not a failure: no error banner, no retry prompt.
      const aborted =
        controller.signal.aborted || (err instanceof Error && err.name === 'AbortError');
      if (!aborted) {
        const errorMessage = err instanceof Error ? err.message : 'Unknown error occurred';
        recordDiagnostic('error', 'Prompt failed', errorMessage);
        setError(new Error(errorMessage));
        setLastFailedInput(prompt);
      }
    } finally {
      window.clearInterval(timer);
      setProgress(null);
      abortRef.current = null;
      setIsLoading(false);
      onFocusInput?.();
    }
  };

  const cancel = () => {
    abortRef.current?.abort();
    setProgress(null);
    setIsLoading(false);
  };

  const applyRestoredState = useCallback(
    async (modeler: unknown, state: { graph: RichGraph; xml: string | null }) => {
      const m = modeler as ModelerLike;
      if (state.xml) {
        try {
          await m.importXML(state.xml);
        } catch {
          await renderToModeler(modeler, state.graph);
        }
      } else {
        await renderToModeler(modeler, state.graph);
      }
      service<{ zoom: (v: string, f?: string) => void }>(m, 'canvas').zoom(
        'fit-viewport',
        'auto',
      );
      const xml = await readXml(modeler);
      markProgrammaticCanvasXml(xml);
      clearCanvasDraft();
      appliedGraphRef.current = state.graph;
      appliedXmlRef.current = xml;
      setRichGraph(state.graph);
    },
    [setRichGraph],
  );

  const restorePrevious = useCallback(async () => {
    const snapshot = getLatestGraphSnapshot();
    if (!snapshot) {
      setRenderError('No previous diagram to restore.');
      return;
    }
    const modeler = getModeler();
    if (!modeler) {
      setRenderError('Canvas is not ready.');
      return;
    }

    const ok = await requestConfirmation({
      title: 'Restore previous diagram?',
      description: 'This replaces the current diagram with the version before the last applied edit.',
      details: [
        snapshot.label ? `Previous edit: ${snapshot.label}` : 'Previous diagram snapshot',
        `Saved: ${new Date(snapshot.savedAt).toLocaleString()}`,
        'The current diagram will be replaced.',
      ],
      confirmLabel: 'Restore diagram',
      cancelLabel: 'Keep current diagram',
      destructive: true,
    });
    if (!ok) return;

    const previous = appliedGraphRef.current
      ? { graph: appliedGraphRef.current, xml: appliedXmlRef.current, label: snapshot.label }
      : null;

    try {
      await applyRestoredState(modeler, snapshot);
      redoRef.current = previous;
      setCanRedo(previous !== null);
      removeLatestGraphSnapshot();
      setSnapshotCount(countGraphSnapshots());
      updateMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          display: snapshot.label
            ? `Restored the diagram from before: ${snapshot.label}`
            : 'Restored the previous diagram.',
          payload: 'Restored the previous diagram.',
        },
      ]);
      notifyCompletion({
        kind: 'restore',
        title: 'Previous diagram restored',
        detail: snapshot.label ? `Restored before: ${snapshot.label}` : undefined,
      });
      setRenderError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      recordDiagnostic('error', 'Restore failed', message);
      setRenderError(`Failed to restore previous diagram: ${message}`);
    }
  }, [
    applyRestoredState,
    getModeler,
    notifyCompletion,
    requestConfirmation,
    updateMessages,
  ]);

  // Undo the restore itself. The two states swap, so repeated clicks toggle.
  const redoPrevious = useCallback(async () => {
    const redo = redoRef.current;
    if (!redo) return;
    const modeler = getModeler();
    if (!modeler) {
      setRenderError('Canvas is not ready.');
      return;
    }
    const current = appliedGraphRef.current
      ? { graph: appliedGraphRef.current, xml: appliedXmlRef.current, label: '' }
      : null;

    try {
      await applyRestoredState(modeler, redo);
      redoRef.current = current;
      setCanRedo(current !== null);
      updateMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          display: 'Re-applied the diagram from before the restore.',
          payload: 'Re-applied the diagram from before the restore.',
        },
      ]);
      notifyCompletion({ kind: 'restore', title: 'Restore undone' });
      setRenderError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      recordDiagnostic('error', 'Redo failed', message);
      setRenderError(`Failed to redo: ${message}`);
    }
  }, [applyRestoredState, getModeler, notifyCompletion, updateMessages]);

  return {
    state: {
      messages,
      input,
      selectedModel: effectiveSelectedModel,
      isLoading,
      error,
      renderError,
      lastFailedInput,
      progress,
      confirmRequest,
      isConfigured,
      provider,
      defaultModel,
      availableModels,
      modelsFromFallback,
      snapshotCount,
      canRedo,
      completion,
    },
    actions: {
      setInput,
      setSelectedModel,
      setRenderError,
      setLastFailedInput,
      resolveConfirmation,
      handleRetry,
      onSubmit,
      cancel,
      restorePrevious,
      redoPrevious,
      dismissCompletion,
    },
  };
}
