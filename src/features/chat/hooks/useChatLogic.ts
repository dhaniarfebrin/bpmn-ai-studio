import { useState, useMemo, useEffect, useRef } from 'react';
import { analyzeRichGraph, editRichGraph } from '@/lib/llmTransport';
import { useAppStore } from '@/store/useAppStore';
import { getAdapter } from '@/lib/providers';
import { fallbackModels } from '@/lib/providerModels';
import { useBpmnModeler } from '@/features/bpmn/BpmnModelerContext';
import { applyGraphOps } from '@/lib/applyGraphOps';
import { diffGraphs } from '@/lib/graphDiff';
import { graphToXml } from '@/lib/graphToXml';
import { validateBpmnXml } from '@/lib/bpmnValidate';
import type { ModdleLike } from '@/lib/bpmnValidate';
import { richGraphToRenderGraph } from '@/lib/richGraphToRender';
import type { RichGraph } from '@/lib/richGraphSchema';
import type { ChatMessage } from '../types';

// bpmn-moddle parse messages mean the XML cannot be imported at all. Every other
// validator message is advisory, so the import must still be attempted.
const PARSE_ERROR_RE = /unparsable|failed to parse|line:\s*\d+/i;

type ApplyGuard = { begin: () => void; end: (save?: boolean) => void };

type ConnectionElement = {
  id: string;
  waypoints: unknown[];
  di?: { waypoint?: unknown };
};
type ElementRegistryLike = { getAll: () => unknown[] };
type ModelingLike = { layoutConnection: (connection: ConnectionElement) => void };
type CommandStackLike = { clear: () => void };

// BpmnCanvas attaches the apply guard to the modeler instance it owns.
type ModelerLike = {
  importXML: (xml: string) => Promise<unknown>;
  get: (name: string) => unknown;
  __applyGuard?: unknown;
};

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

function applierOf(modeler: ModelerLike): ApplyGuard | null {
  const guard = modeler.__applyGuard;
  if (typeof guard !== 'object' || guard === null) return null;
  if (!('begin' in guard) || typeof guard.begin !== 'function') return null;
  if (!('end' in guard) || typeof guard.end !== 'function') return null;
  const { begin, end } = guard;
  return {
    begin: () => begin.call(guard),
    end: (save = true) => end.call(guard, save),
  };
}

// Waypoints are produced here, after import, because the XML carries none.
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

async function renderToModeler(modeler: unknown, graph: RichGraph): Promise<void> {
  const xml = graphToXml(richGraphToRenderGraph(graph));
  const { setBpmnImportWarnings } = useAppStore.getState();
  // Callers pass the bpmn-js Modeler from context; only these members are used.
  const m = modeler as ModelerLike;

  let warnings: string[] = [];
  let parseError: string | null = null;
  try {
    const validation = await validateBpmnXml(xml, service<ModdleLike>(m, 'moddle'));
    warnings = validation.warnings;
    if (!validation.ok) {
      parseError = warnings.find((warning) => PARSE_ERROR_RE.test(warning)) ?? null;
    }
  } catch {
    // Fail open: a broken validator must never block rendering.
  }

  if (parseError) {
    setBpmnImportWarnings(warnings);
    throw new Error(parseError);
  }

  const guard = applierOf(m);
  guard?.begin();
  try {
    await m.importXML(xml);
    layoutConnections(m);
  } catch (err) {
    guard?.end(false);
    throw err;
  }
  guard?.end();
  setBpmnImportWarnings(warnings);
}

export function useChatLogic() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [selectedModel, setSelectedModel] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [lastFailedInput, setLastFailedInput] = useState<string | null>(null);

  const { getModeler } = useBpmnModeler();
  // The graph the canvas currently shows; only updated when the modeler is in sync.
  const appliedGraphRef = useRef<RichGraph | null>(null);

  const isConfigured = useAppStore((state) => state.isConfigured);
  const provider = useAppStore((state) => state.provider);
  const storedModels = useAppStore((state) => state.availableModels);
  const routerModels = useAppStore((state) => state.routerModels);
  const richGraph = useAppStore((state) => state.richGraph);
  const setRichGraph = useAppStore((state) => state.setRichGraph);

  const currentAdapter = useMemo(() => getAdapter(provider), [provider]);
  const defaultModel = useMemo(() => currentAdapter.defaultModel, [currentAdapter]);

  const availableModels = useMemo(() => {
    if (provider === 'router') return routerModels;
    return storedModels.length > 0 ? storedModels : fallbackModels[provider];
  }, [provider, storedModels, routerModels]);

  // Boot-time: render persisted richGraph into modeler once available.
  useEffect(() => {
    if (!richGraph) return;
    let cancelled = false;
    const tryRender = async () => {
      // Modeler may not be ready on first tick.
      for (let i = 0; i < 20 && !cancelled; i++) {
        const modeler = getModeler();
        if (modeler) {
          try {
            await renderToModeler(modeler, richGraph);
            appliedGraphRef.current = richGraph;
          } catch (err) {
            console.warn('Failed to render persisted RichGraph:', err);
          }
          return;
        }
        await new Promise((r) => setTimeout(r, 50));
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

  const onSubmit = async (onFocusInput?: () => void) => {
    if (!input.trim() || !isConfigured || isLoading) return;

    const modeler = getModeler();
    const prompt = input.trim();

    const userMessage: ChatMessage = { role: 'user', display: prompt, payload: prompt };
    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    setIsLoading(true);
    setError(null);
    setRenderError(null);

    try {
      const modelToUse = selectedModel.trim() || defaultModel;
      if (provider === 'router' && !modelToUse) {
        setRenderError('Pilih model dulu di dropdown. Tambahkan model di Settings.');
        setIsLoading(false);
        return;
      }

      const result: RichGraph = richGraph
        ? await editRichGraph(richGraph, prompt, modelToUse)
        : await analyzeRichGraph(prompt, modelToUse);

      let synced = false;
      if (modeler) {
        const prevGraph = appliedGraphRef.current;
        if (prevGraph) {
          const { ops, structural } = diffGraphs(prevGraph, result);
          if (ops.length === 0) {
            synced = true;
          } else if (!structural && ops.every((op) => op.kind === 'update-element')) {
            // Only property updates are replayed in place. Creating, removing and
            // reconnecting shapes needs the canvas to be in a known-good state and
            // has no browser coverage yet, so those still take the import path.
            synced = applyGraphOps(modeler, prevGraph, result, ops);
          }
        }
        if (!synced) {
          try {
            await renderToModeler(modeler, result);
            synced = true;
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            setRenderError(`Failed to render diagram: ${msg}`);
            setLastFailedInput(prompt);
          }
        }
      }
      if (synced) appliedGraphRef.current = result;

      setRichGraph(result);

      setMessages((prev) => [
        ...prev,
        { role: 'assistant', display: result.description, payload: result.description },
      ]);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown error occurred';
      setError(new Error(errorMessage));
      setLastFailedInput(prompt);
    } finally {
      setIsLoading(false);
      onFocusInput?.();
    }
  };

  // Kept as no-op stubs so ChatWindow's LaneConversionModal contract still works.
  const handleLaneConversionConfirm = async () => {};
  const handleLaneConversionCancel = () => {};

  return {
    state: {
      messages,
      input,
      selectedModel,
      isLoading,
      error,
      renderError,
      lastFailedInput,
      showLaneConversionModal: false,
      isConfigured,
      provider,
      defaultModel,
      availableModels,
    },
    actions: {
      setInput,
      setSelectedModel,
      setRenderError,
      setLastFailedInput,
      handleLaneConversionConfirm,
      handleLaneConversionCancel,
      handleRetry,
      onSubmit,
    },
  };
}
