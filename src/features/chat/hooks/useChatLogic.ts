import { useState, useMemo } from 'react';
import { streamLLMResponse } from '@/lib/llmTransport';
import { SYSTEM_PROMPT } from '@/lib/skill';
import { useAppStore } from '@/store/useAppStore';
import { getAdapter } from '@/lib/providers';
import { fallbackModels } from '@/lib/providerModels';
import { useBpmnModeler } from '@/features/bpmn/BpmnModelerContext';
import { extractBpmnLogic } from '@/lib/bpmnSemantic';
import { parseAssistantOutput } from '@/lib/bpmnParser';
import { applyCommands, autoLayoutCanvas } from '@/lib/bpmnCommands';
import { layoutBpmnXml, xmlHasLaneOrPool } from '@/lib/bpmnLayout';
import type { UIMessage } from '@/lib/providers';
import type { ChatMessage } from '../types';

export function useChatLogic() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [selectedModel, setSelectedModel] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [lastFailedInput, setLastFailedInput] = useState<string | null>(null);
  
  const [pendingLaneXml, setPendingLaneXml] = useState<string | null>(null);
  const [showLaneConversionModal, setShowLaneConversionModal] = useState(false);

  const { getModeler } = useBpmnModeler();

  const isConfigured = useAppStore((state) => state.isConfigured);
  const provider = useAppStore((state) => state.provider);
  const storedModels = useAppStore((state) => state.availableModels);

  const currentAdapter = useMemo(() => getAdapter(provider), [provider]);
  const defaultModel = useMemo(() => currentAdapter.defaultModel, [currentAdapter]);

  const availableModels = useMemo(
    () => (storedModels.length > 0 ? storedModels : fallbackModels[provider]),
    [storedModels, provider]
  );

  const handleLaneConversionConfirm = async () => {
    if (pendingLaneXml && getModeler()) {
      try {
        const modeler = getModeler();
        const layoutedXml = await layoutBpmnXml(pendingLaneXml);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (modeler as any).importXML(layoutedXml);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setRenderError(`Failed to import diagram with lanes: ${msg}`);
      }
    }
    setPendingLaneXml(null);
    setShowLaneConversionModal(false);
  };

  const handleLaneConversionCancel = () => {
    setPendingLaneXml(null);
    setShowLaneConversionModal(false);
    setMessages((prev) => [
      ...prev,
      {
        role: 'assistant',
        display: 'Konversi diagram ke format Swimlane/Pool dibatalkan.',
        payload: 'User cancelled lane conversion.',
      },
    ]);
  };

  const handleRetry = () => {
    if (!lastFailedInput) return;
    setInput(lastFailedInput);
    setLastFailedInput(null);
    setRenderError(null);
  };

  const onSubmit = async (onFocusInput?: () => void) => {
    if (!input.trim() || !isConfigured || isLoading) return;

    const modeler = getModeler();
    const semantic = modeler ? extractBpmnLogic(modeler) : { nodes: [] };

    const enrichedUserContent = `[STATE]
${JSON.stringify(semantic)}

[REQ]
${input}`;

    const userMessage: ChatMessage = {
      role: 'user',
      display: input,
      payload: enrichedUserContent,
    };

    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    setIsLoading(true);
    setError(null);
    setRenderError(null);

    try {
      let assistantContent = '';
      const modelToUse = selectedModel.trim() || defaultModel;

      // Build history for LLM with pruning: only latest user message carries [STATE]
      // Sliding window: keep only the last 10 messages to save context token
      const recentMessages = messages.slice(-10);
      const historyForLLM: UIMessage[] = recentMessages.map((msg) => ({
        role: msg.role,
        content:
          msg.role === 'user'
            ? msg.display // Old user message: strip enrichment, use display only
            : msg.payload, // Assistant: use payload
      }));
      historyForLLM.push({ role: 'user', content: enrichedUserContent });

      const generator = streamLLMResponse(historyForLLM, SYSTEM_PROMPT, modelToUse);

      for await (const event of generator) {
        if (event.type === 'text_delta' && event.text) {
          assistantContent += event.text;
        }
      }

      if (assistantContent) {
        const parsed = parseAssistantOutput(assistantContent);

        // Execute canvas operations based on output kind
        if (parsed.kind === 'commands' && modeler) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const result = applyCommands(modeler as any, parsed.commands);
          
          if (result.failed.length > 0) {
            const failedSummary = result.failed
              .map((f) => `${f.cmd.action} (${f.reason})`)
              .join(', ');
            setRenderError(
              `${result.ok}/${parsed.commands.length} commands applied. Failed: ${failedSummary}`
            );
          }

          // Force auto-layout after applying commands to rectify nodes (XY, deduplication, overlapping)
          // We apply this strictly to Lane/Pool configurations using our smart autoLayoutCanvas
          try {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const currentGraph = extractBpmnLogic(modeler as any);
            if (currentGraph.hasLanes || currentGraph.hasPools) {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              autoLayoutCanvas(modeler as any);
            } else {
               // Normal layout for non-collaboration processes
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const currentXml = await (modeler as any).saveXML({ format: true });
              if (currentXml.xml) {
                const layoutedXml = await layoutBpmnXml(currentXml.xml);
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                await (modeler as any).importXML(layoutedXml);
              }
            }
          } catch (layoutErr) {
            console.warn('Failed to auto-layout after commands:', layoutErr);
          }

        } else if (parsed.kind === 'replace_xml' && modeler) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const currentGraph = extractBpmnLogic(modeler as any);
          const currentHasStructure = currentGraph.hasLanes || currentGraph.hasPools;
          const incomingHasLaneOrPool = xmlHasLaneOrPool(parsed.xml);

          if (!currentHasStructure && incomingHasLaneOrPool && currentGraph.nodes.length > 0) {
            setPendingLaneXml(parsed.xml);
            setShowLaneConversionModal(true);
            
            setMessages((prev) => [
              ...prev,
              {
                role: 'assistant',
                display: parsed.explanation,
                payload: parsed.explanation,
              },
            ]);
            setIsLoading(false);
            return;
          }

          try {
            const layoutedXml = await layoutBpmnXml(parsed.xml);
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            await (modeler as any).importXML(layoutedXml);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            setRenderError(`Failed to import diagram: ${msg}`);
          }
        } else if (parsed.kind === 'incomplete_xml') {
          setRenderError(`Diagram tidak diperbarui: ${parsed.reason}.`);
          setLastFailedInput(userMessage.display);
        } else if (parsed.kind === 'invalid_commands') {
          setRenderError(`Diagram tidak diperbarui: ${parsed.reason}.`);
        }

        // Push assistant message with explanation (XML/commands hidden from UI)
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            display: parsed.explanation,
            payload: parsed.explanation,
          },
        ]);
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown error occurred';
      setError(new Error(errorMessage));
    } finally {
      setIsLoading(false);
      onFocusInput?.();
    }
  };

  return {
    state: {
      messages,
      input,
      selectedModel,
      isLoading,
      error,
      renderError,
      lastFailedInput,
      showLaneConversionModal,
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
    }
  };
}
