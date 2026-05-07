import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Send, AlertCircle, Loader } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { streamLLMResponse } from '@/lib/llmTransport';
import { SYSTEM_PROMPT } from '@/lib/skill';
import { useAppStore } from '@/store/useAppStore';
import { getProviderDisplayName, getAdapter } from '@/lib/providers';
import { fallbackModels } from '@/lib/providerModels';
import { useBpmnModeler } from '@/features/bpmn/BpmnModelerContext';
import { extractBpmnLogic } from '@/lib/bpmnSemantic';
import { parseAssistantOutput } from '@/lib/bpmnParser';
import { applyCommands } from '@/lib/bpmnCommands';
// @ts-expect-error - bpmn-auto-layout has no type declarations
import { layoutProcess } from 'bpmn-auto-layout';
import type { UIMessage } from '@/lib/providers';

type ChatMessage = {
  role: 'user' | 'assistant';
  display: string;
  payload: string;
};

export function ChatWindow() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [selectedModel, setSelectedModel] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [lastFailedInput, setLastFailedInput] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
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

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, scrollToBottom]);

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!input.trim() || !isConfigured || isLoading) return;

    const modeler = getModeler();
    const semantic = modeler ? extractBpmnLogic(modeler) : { nodes: [] };

    const enrichedUserContent = `[CURRENT DIAGRAM STATE]
${JSON.stringify(semantic)}

[USER REQUEST]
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

      // Build history for LLM with pruning: only latest user message carries [CURRENT DIAGRAM STATE]
      const historyForLLM: UIMessage[] = messages.map((msg) => ({
        role: msg.role,
        content:
          msg.role === 'user' && messages.indexOf(msg) !== messages.length
            ? msg.display // Old user message: strip enrichment, use display only
            : msg.payload, // Latest user (will be added next) or assistant: use payload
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
        if (parsed.kind === 'replace_xml' && modeler) {
          try {
            const layoutedXml = await layoutProcess(parsed.xml);
            await modeler.importXML(layoutedXml);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            setRenderError(`Failed to import diagram: ${msg}`);
          }
        } else if (parsed.kind === 'commands' && modeler) {
          const result = applyCommands(modeler, parsed.commands);
          if (result.failed.length > 0) {
            const failedSummary = result.failed
              .map((f) => `${f.cmd.action} (${f.reason})`)
              .join(', ');
            setRenderError(
              `${result.ok}/${parsed.commands.length} commands applied. Failed: ${failedSummary}`
            );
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
      if (inputRef.current) {
        inputRef.current.focus();
      }
    }
  };

  const handleRetry = () => {
    if (!lastFailedInput) return;
    setInput(lastFailedInput);
    setLastFailedInput(null);
    setRenderError(null);
  };

  return (
    <div className="flex flex-col h-full bg-white">
      {/* Header */}
      <div className="h-14 px-4 py-3 border-b border-slate-200 bg-white flex flex-col justify-center flex-shrink-0">
        <h2 className="text-sm font-semibold text-slate-900">AI Assistant</h2>
        {isConfigured ? (
          <p className="text-xs text-slate-500 mt-0.5">Using {getProviderDisplayName(provider)}</p>
        ) : (
          <p className="text-xs text-amber-600 mt-0.5">Configure API key to start</p>
        )}
      </div>

      {/* API Error Banner */}
      {error && (
        <div className="bg-red-50 border-b border-red-200 px-4 py-2 flex items-start gap-3">
          <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-sm text-red-900 font-medium">API Error</p>
            <p className="text-xs text-red-800 mt-0.5 break-words">{error.message}</p>
          </div>
        </div>
      )}

      {/* Render Error Banner */}
      {renderError && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 flex items-start gap-3">
          <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0 flex items-center justify-between">
            <div>
              <p className="text-sm text-amber-900 font-medium">Diagram Render Warning</p>
              <p className="text-xs text-amber-800 mt-0.5 break-words">{renderError}</p>
            </div>
            <div className="flex gap-2 ml-2">
              {lastFailedInput && (
                <button
                  onClick={handleRetry}
                  className="text-amber-700 hover:text-amber-800 text-xs font-medium whitespace-nowrap px-2 py-1 border border-amber-300 rounded"
                >
                  Retry
                </button>
              )}
              <button
                onClick={() => {
                  setRenderError(null);
                  setLastFailedInput(null);
                }}
                className="text-amber-600 hover:text-amber-700 text-xs font-medium whitespace-nowrap"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-white">
        {messages.length === 0 ? (
          <div className="flex items-start gap-3">
            <div className="flex-1 border-l-2 border-indigo-600 pl-3">
              <p className="text-xs font-medium text-slate-600 mb-1">AI</p>
              <p className="text-sm text-slate-700 leading-relaxed">
                Hello! I'm your BPMN AI Assistant. Describe the business process you'd like to
                diagram, and I'll generate a BPMN model for you.
              </p>
            </div>
          </div>
        ) : (
          messages.map((message, idx) => {
            const isUser = message.role === 'user';
            return (
              <div key={idx} className={isUser ? 'flex justify-end' : 'flex items-start gap-3'}>
                {isUser ? (
                  <div className="max-w-xs bg-indigo-100 rounded-lg px-3 py-2">
                    <p className="text-xs font-medium text-indigo-900 mb-1 text-right">You</p>
                    <p className="text-sm text-indigo-900 break-words whitespace-pre-wrap">
                      {message.display}
                    </p>
                  </div>
                ) : (
                  <div className="flex-1 border-l-2 border-indigo-600 pl-3">
                    <p className="text-xs font-medium text-slate-600 mb-1">AI</p>
                    <p className="text-sm text-slate-700 leading-relaxed break-words whitespace-pre-wrap">
                      {message.display}
                    </p>
                  </div>
                )}
              </div>
            );
          })
        )}

        {isLoading && (
          <div className="flex items-start gap-3">
            <div className="flex-1 border-l-2 border-indigo-600 pl-3">
              <p className="text-xs font-medium text-slate-600 mb-1">AI</p>
              <p className="text-sm text-slate-700 flex items-center gap-2">
                <Loader className="w-3 h-3 animate-spin" />
                <span>Generating response...</span>
              </p>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input Area */}
      <div className="border-t border-slate-200 bg-white flex-shrink-0">
        {/* Model Selector */}
        {isConfigured && (
          <div className="px-3 pt-3 pb-2 border-b border-slate-200">
            <label htmlFor="model" className="text-xs font-medium text-slate-600 block mb-1.5">
              Model
            </label>
            <select
              id="model"
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              disabled={isLoading}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white text-slate-900 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
            >
              <option value="">Default: {defaultModel}</option>
              {availableModels.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.label}
                </option>
              ))}
            </select>
            {selectedModel && availableModels.find((m) => m.id === selectedModel)?.description && (
              <p className="text-xs text-slate-500 mt-1">
                {availableModels.find((m) => m.id === selectedModel)?.description}
              </p>
            )}
          </div>
        )}

        {/* Message Input */}
        <form onSubmit={onSubmit} className="flex gap-2 p-3">
          <Input
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              isConfigured ? 'Describe your BPMN diagram...' : 'Configure API key in settings first'
            }
            disabled={!isConfigured || isLoading}
            className="flex-1 bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-indigo-500 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
          />
          <Button
            type="submit"
            size="sm"
            disabled={!isConfigured || !input.trim() || isLoading}
            className="bg-indigo-600 hover:bg-indigo-700 text-white px-3 flex items-center gap-2 disabled:bg-slate-400 disabled:cursor-not-allowed"
          >
            <Send className="w-4 h-4" />
          </Button>
        </form>
      </div>
    </div>
  );
}
