import { useState, useMemo } from 'react';
import type { FinishReason } from 'ai';
import { streamLLMResponse, generateGraph } from '@/lib/llmTransport';
import { SYSTEM_PROMPT, GRAPH_SYSTEM_PROMPT } from '@/lib/skill';
import { useAppStore } from '@/store/useAppStore';
import { getAdapter } from '@/lib/providers';
import { fallbackModels } from '@/lib/providerModels';
import { useBpmnModeler } from '@/features/bpmn/BpmnModelerContext';
import { extractBpmnLogic } from '@/lib/bpmnSemantic';
import { extractGraph } from '@/lib/graphExtract';
import { applyPatch } from '@/lib/patchApply';
import { graphToXml, fullGraphToRenderGraph } from '@/lib/graphToXml';
import { normalizeCoords } from '@/lib/coordSystem';
import type { FullGraph } from '@/lib/graphSchema';
import { parseAssistantOutput, extractCompleteCommands } from '@/lib/bpmnParser';
import { applyCommands, autoLayoutCanvas, type BpmnCommand } from '@/lib/bpmnCommands';
import { layoutBpmnXml, xmlHasLaneOrPool } from '@/lib/bpmnLayout';
import {
  MAX_CONTINUATION_ROUNDS,
  COMMAND_BATCH_SIZE,
  CONTINUATION_HINT,
} from '@/lib/llmLimits';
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
  const routerModels = useAppStore((state) => state.routerModels);
  const useNewPipeline = useAppStore((state) => state.useNewPipeline);

  const currentAdapter = useMemo(() => getAdapter(provider), [provider]);
  const defaultModel = useMemo(() => currentAdapter.defaultModel, [currentAdapter]);

  const availableModels = useMemo(() => {
    if (provider === 'router') return routerModels;
    return storedModels.length > 0 ? storedModels : fallbackModels[provider];
  }, [provider, storedModels, routerModels]);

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
      const modelToUse = selectedModel.trim() || defaultModel;

      if (provider === 'router' && !modelToUse) {
        setRenderError('Pilih model dulu di dropdown. Tambahkan model di Settings.');
        setIsLoading(false);
        return;
      }

      // Sliding window base history; strip enrichment on old user turns.
      const recentMessages = messages.slice(-10);
      const historyForLLM: UIMessage[] = recentMessages.map((msg) => ({
        role: msg.role,
        content: msg.role === 'user' ? msg.display : msg.payload,
      }));
      historyForLLM.push({ role: 'user', content: enrichedUserContent });

      // ── New declarative pipeline ──────────────────────────────────────────
      if (useNewPipeline) {
        const currentGraph = modeler
          ? extractGraph(modeler)
          : ({ mode: 'full' as const, explanation: '', nodes: [] } satisfies FullGraph);
        // Replace last history entry with FullGraph-based STATE
        const graphStateContent = `[STATE]\n${JSON.stringify(currentGraph)}\n\n[REQ]\n${input}`;
        historyForLLM[historyForLLM.length - 1] = { role: 'user', content: graphStateContent };

        const response = await generateGraph(historyForLLM, GRAPH_SYSTEM_PROMPT, modelToUse);

        let newGraph: FullGraph;
        if (response.mode === 'patch') {
          newGraph = applyPatch(currentGraph, response.ops);
        } else {
          newGraph = response;
        }

        const normalizedGraph: FullGraph = { ...newGraph, nodes: normalizeCoords(newGraph.nodes) };
        const xml = graphToXml(fullGraphToRenderGraph(normalizedGraph));

        if (modeler) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          await (modeler as any).importXML(xml);
        }

        if (response.explanation) {
          setMessages((prev) => [
            ...prev,
            { role: 'assistant', display: response.explanation, payload: response.explanation },
          ]);
        }
        return;
      }
      // ─────────────────────────────────────────────────────────────────────

      let finalExplanation = '';
      let stitchedXmlContent = '';
      let handledAsCommands = false;
      let handledAsXml = false;
      let lastFinishReason: FinishReason | undefined;
      let anyProgress = false;

      for (let round = 0; round < MAX_CONTINUATION_ROUNDS; round++) {
        let assistantContent = '';
        let finishReason: FinishReason | undefined;

        const generator = streamLLMResponse(historyForLLM, SYSTEM_PROMPT, modelToUse);
        for await (const event of generator) {
          if (event.type === 'text_delta' && event.text) {
            assistantContent += event.text;
          } else if (event.type === 'finish') {
            finishReason = event.finishReason;
          }
        }
        lastFinishReason = finishReason;

        if (!assistantContent) break;
        if (finishReason === 'content-filter' || finishReason === 'error') {
          setRenderError(`LLM stopped: ${finishReason}`);
          break;
        }

        const truncated = finishReason === 'length';
        const hasJson = /```json/.test(assistantContent) || /^\s*\[/.test(assistantContent.trim());
        const hasXml =
          /<\?xml/i.test(assistantContent) || /<definitions/i.test(assistantContent);

        if (hasJson && !handledAsXml) {
          handledAsCommands = true;

          let commands: BpmnCommand[] = [];
          let explanation = '';
          let invalidReason: string | null = null;

          if (truncated) {
            const extracted = extractCompleteCommands(assistantContent);
            commands = extracted.commands;
            explanation = extracted.explanation;
          } else {
            const parsed = parseAssistantOutput(assistantContent);
            if (parsed.kind === 'commands') {
              commands = parsed.commands;
              explanation = parsed.explanation;
            } else if (parsed.kind === 'invalid_commands') {
              const extracted = extractCompleteCommands(assistantContent);
              commands = extracted.commands;
              explanation = extracted.explanation || parsed.explanation;
              if (commands.length === 0) invalidReason = parsed.reason;
            } else if ('explanation' in parsed) {
              explanation = parsed.explanation;
            }
          }

          if (explanation) {
            finalExplanation += (finalExplanation ? '\n' : '') + explanation;
          }

          let appliedThisRound = 0;
          const failedSummary: string[] = [];
          if (modeler && commands.length > 0) {
            for (let start = 0; start < commands.length; start += COMMAND_BATCH_SIZE) {
              const batch = commands.slice(start, start + COMMAND_BATCH_SIZE);
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const result = applyCommands(modeler as any, batch);
              appliedThisRound += result.ok;
              if (result.failed.length > 0) {
                failedSummary.push(
                  ...result.failed.map((f) => `${f.cmd.action} (${f.reason})`)
                );
              }
            }
          }
          if (appliedThisRound > 0) anyProgress = true;

          if (failedSummary.length > 0) {
            setRenderError(
              `${appliedThisRound}/${commands.length} commands applied. Failed: ${failedSummary.join(', ')}`
            );
          } else if (invalidReason) {
            setRenderError(`Diagram tidak diperbarui: ${invalidReason}.`);
          }

          if (!truncated) break;
          if (appliedThisRound === 0) break; // no progress → stop

          // Prepare continuation turn with fresh [STATE].
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const currentSemantic = modeler ? extractBpmnLogic(modeler as any) : { nodes: [] };
          historyForLLM.push({ role: 'assistant', content: assistantContent });
          historyForLLM.push({
            role: 'user',
            content: `[STATE]\n${JSON.stringify(currentSemantic)}\n\n[REQ]\n${CONTINUATION_HINT}`,
          });
        } else if (hasXml) {
          handledAsXml = true;
          stitchedXmlContent += assistantContent;
          if (!truncated) break;
          historyForLLM.push({ role: 'assistant', content: assistantContent });
          historyForLLM.push({ role: 'user', content: CONTINUATION_HINT });
        } else {
          finalExplanation += (finalExplanation ? '\n' : '') + assistantContent.trim();
          break;
        }
      }

      if (handledAsCommands && modeler && anyProgress) {
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const currentGraph = extractBpmnLogic(modeler as any);
          if (currentGraph.hasLanes || currentGraph.hasPools) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            autoLayoutCanvas(modeler as any);
          } else {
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
      } else if (handledAsXml) {
        const parsed = parseAssistantOutput(stitchedXmlContent);
        if (parsed.kind === 'replace_xml' && modeler) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const currentGraph = extractBpmnLogic(modeler as any);
          const currentHasStructure = currentGraph.hasLanes || currentGraph.hasPools;
          const incomingHasLaneOrPool = xmlHasLaneOrPool(parsed.xml);

          if (
            !currentHasStructure &&
            incomingHasLaneOrPool &&
            currentGraph.nodes.length > 0
          ) {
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
          if (parsed.explanation) finalExplanation = parsed.explanation;
        } else if (parsed.kind === 'incomplete_xml') {
          setRenderError(`Diagram tidak diperbarui: ${parsed.reason}.`);
          setLastFailedInput(userMessage.display);
          if (parsed.explanation) finalExplanation = parsed.explanation;
        }
      }

      if (lastFinishReason === 'length' && handledAsCommands) {
        setRenderError(
          `Response terpotong setelah ${MAX_CONTINUATION_ROUNDS} kali percobaan. Coba minta lebih spesifik.`
        );
        setLastFailedInput(userMessage.display);
      }

      if (finalExplanation) {
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            display: finalExplanation,
            payload: finalExplanation,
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
      useNewPipeline,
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
