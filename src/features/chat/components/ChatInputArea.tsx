import { Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { ModelOption } from '@/lib/providerModels';

interface ChatInputAreaProps {
  input: string;
  setInput: (val: string) => void;
  selectedModel: string;
  setSelectedModel: (val: string) => void;
  isLoading: boolean;
  isConfigured: boolean;
  defaultModel: string;
  availableModels: ModelOption[];
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}

export function ChatInputArea({
  input,
  setInput,
  selectedModel,
  setSelectedModel,
  isLoading,
  isConfigured,
  defaultModel,
  availableModels,
  onSubmit,
  inputRef,
}: ChatInputAreaProps) {
  return (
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
  );
}
