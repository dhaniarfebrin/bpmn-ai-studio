import { useEffect } from 'react';
import { Send, Undo2, Redo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { AlertBanners } from './AlertBanners';
import type { ModelOption } from '@/lib/providerModels';

const MAX_PROMPT_HEIGHT = 128;

interface FloatingPromptCardProps {
  input: string;
  setInput: (val: string) => void;
  selectedModel: string;
  setSelectedModel: (val: string) => void;
  isLoading: boolean;
  progress?: string | null;
  onCancel?: () => void;
  isConfigured: boolean;
  defaultModel: string;
  availableModels: ModelOption[];
  modelListFallback: boolean;
  snapshotCount: number;
  canRedo: boolean;
  usageLabel: string | null;
  onRestore: () => void;
  onRedo: () => void;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  // Banner props
  error: Error | null;
  renderError: string | null;
  lastFailedInput: string | null;
  onRetry: () => void;
  onDismissRenderError: () => void;
}

export function FloatingPromptCard({
  input,
  setInput,
  selectedModel,
  setSelectedModel,
  isLoading,
  progress,
  onCancel,
  isConfigured,
  defaultModel,
  availableModels,
  modelListFallback,
  snapshotCount,
  canRedo,
  usageLabel,
  onRestore,
  onRedo,
  onSubmit,
  inputRef,
  error,
  renderError,
  lastFailedInput,
  onRetry,
  onDismissRenderError,
}: FloatingPromptCardProps) {
  useEffect(() => {
    const textarea = inputRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, MAX_PROMPT_HEIGHT)}px`;
  }, [input, inputRef]);

  return (
    <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-10 w-[min(720px,calc(100vw-2rem))]">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden">
        {/* Alert banners stacked above input */}
        {(error || renderError) && (
          <div className="border-b border-slate-200">
            <AlertBanners
              error={error}
              renderError={renderError}
              lastFailedInput={lastFailedInput}
              onRetry={onRetry}
              onDismissRenderError={onDismissRenderError}
            />
          </div>
        )}

        {/* Model selector / restore row */}
        {(isConfigured || snapshotCount > 0 || canRedo || usageLabel) && (
          <div className="px-4 pt-3 pb-2 border-b border-slate-100">
            <div className="flex items-center gap-2">
              {isConfigured && (
                <>
                  <label htmlFor="model-float" className="text-xs font-medium text-slate-500 whitespace-nowrap">
                    Model
                  </label>
                  <select
                    id="model-float"
                    value={selectedModel}
                    onChange={(e) => setSelectedModel(e.target.value)}
                    disabled={isLoading}
                    className="flex-1 px-2.5 py-1 text-xs border border-slate-200 rounded-lg bg-white text-slate-800 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
                  >
                    <option value="">Default: {defaultModel}</option>
                    {availableModels.map((model) => (
                      <option key={model.id} value={model.id}>
                        {model.label}
                      </option>
                    ))}
                  </select>
                </>
              )}
              {usageLabel && (
                <span
                  className="ml-auto shrink-0 text-[11px] tabular-nums text-slate-400"
                  title="Tokens used by the last request"
                >
                  {usageLabel}
                </span>
              )}
              {snapshotCount > 0 && (
                <button
                  type="button"
                  onClick={onRestore}
                  disabled={isLoading}
                  title={`Restore previous diagram (${snapshotCount} saved)`}
                  aria-label={`Restore previous diagram, ${snapshotCount} saved`}
                  className={`${isConfigured || usageLabel ? '' : 'ml-auto '}flex-shrink-0 flex items-center gap-1 rounded-md border border-slate-200 px-1.5 py-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-40`}
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span className="text-[10px] tabular-nums">{snapshotCount}</span>
                </button>
              )}
              {canRedo && (
                <button
                  type="button"
                  onClick={onRedo}
                  disabled={isLoading}
                  title="Redo the restore"
                  aria-label="Redo the restore"
                  className="flex-shrink-0 rounded-md border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {modelListFallback && isConfigured && (
          <p className="px-4 pb-2 text-[11px] text-amber-700">
            Model list unavailable — using built-in defaults. Verify the model ID in Settings.
          </p>
        )}

        {/* Input row */}
        <form onSubmit={onSubmit} className="flex items-end gap-2 px-4 py-3">
          <Textarea
            ref={inputRef}
            value={input}
            rows={1}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder={
              isConfigured
                ? 'Describe your BPMN diagram... (Shift+Enter for a new line)'
                : 'Configure API key in settings first'
            }
            disabled={!isConfigured || isLoading}
            className="flex-1 min-h-10 max-h-32 resize-none overflow-y-auto bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-indigo-500 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed rounded-lg"
          />
          <Button
            type="submit"
            aria-label="Send prompt"
            size="sm"
            disabled={!isConfigured || !input.trim() || isLoading}
            className="bg-indigo-600 hover:bg-indigo-700 text-white px-3 flex items-center gap-2 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-lg"
          >
            <Send className="w-4 h-4" />
          </Button>
          {isLoading && (
            <>
              {progress && (
                <span className="self-center text-xs text-slate-400 whitespace-nowrap">
                  {progress}
                </span>
              )}
              <Button
                type="button"
                size="sm"
                onClick={onCancel}
                className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-3 rounded-lg"
              >
                Cancel
              </Button>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
