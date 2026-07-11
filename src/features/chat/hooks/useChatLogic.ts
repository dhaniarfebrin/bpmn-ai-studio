import { useState, useMemo, useEffect } from 'react';
import { analyzeRichGraph, editRichGraph } from '@/lib/llmTransport';
import { useAppStore } from '@/store/useAppStore';
import { getAdapter } from '@/lib/providers';
import { fallbackModels } from '@/lib/providerModels';
import { useBpmnModeler } from '@/features/bpmn/BpmnModelerContext';
import { graphToXml } from '@/lib/graphToXml';
import { richGraphToRenderGraph } from '@/lib/richGraphToRender';
import type { RichGraph } from '@/lib/richGraphSchema';
import type { ChatMessage } from '../types';

async function renderToModeler(modeler: unknown, graph: RichGraph): Promise<void> {
  const xml = graphToXml(richGraphToRenderGraph(graph));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (modeler as any).importXML(xml);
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

      if (modeler) {
        try {
          await renderToModeler(modeler, result);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          setRenderError(`Failed to render diagram: ${msg}`);
          setLastFailedInput(prompt);
        }
      }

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
