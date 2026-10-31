import { useEffect } from 'react';
import { Send, Undo2, Redo2, Paperclip, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { AlertBanners } from './AlertBanners';
import type { ModelOption } from '@/lib/providerModels';
import type { Vision } from '@/lib/modelCatalog';
import type { ImageAttachment } from '../imageAttachment';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/i18n';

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
  costLabel: string | null;
  onRestore: () => void;
  onRedo: () => void;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  attachment: ImageAttachment | null;
  /** Image input of the model a send would use. */
  vision: Vision;
  onAttach: (file: File) => void;
  onRemoveAttachment: () => void;
  // Banner props
  error: Error | null;
  renderError: string | null;
  blockedMessage: string | null;
  lastFailedInput: string | null;
  onRetry: () => void;
  onDismissError: () => void;
  onDismissRenderError: () => void;
  onDismissBlocked: () => void;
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
  costLabel,
  onRestore,
  onRedo,
  onSubmit,
  inputRef,
  attachment,
  vision,
  onAttach,
  onRemoveAttachment,
  error,
  renderError,
  blockedMessage,
  lastFailedInput,
  onRetry,
  onDismissError,
  onDismissRenderError,
  onDismissBlocked,
}: FloatingPromptCardProps) {
  const t = useT();
  // A request, or the canvas toolbar's Tidy layout, holds the assistant: input, undo and redo wait.
  const assistantBusy = useAppStore((state) => state.assistantBusy);
  const locked = isLoading || assistantBusy;
  const modelOptions = availableModels.map((model) => ({
    id: model.id,
    text: [
      model.label,
      model.vision === true && t('chat.modelImages'),
      model.deprecated && t('chat.modelDeprecated'),
    ]
      .filter(Boolean)
      .join(' · '),
  }));
  const selectedModelLabel = selectedModel
    ? (modelOptions.find((option) => option.id === selectedModel)?.text ?? selectedModel)
    : t('chat.defaultModel', { model: defaultModel });
  useEffect(() => {
    const textarea = inputRef.current;
    if (!textarea) return;
    // An empty box keeps its one-line minimum: a placeholder that wraps in a narrow card must not grow it.
    textarea.style.height = 'auto';
    if (!input) {
      textarea.style.height = '';
      return;
    }
    textarea.style.height = `${Math.min(textarea.scrollHeight, MAX_PROMPT_HEIGHT)}px`;
  }, [input, inputRef]);

  // The picker input is created on demand so the page keeps a single
  // input[type=file] (the BPMN import one).
  const pickImage = () => {
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = 'image/png,image/jpeg,image/webp';
    picker.onchange = () => {
      const file = picker.files?.[0];
      if (file) onAttach(file);
    };
    picker.click();
  };

  return (
    <div className="chat-card pointer-events-auto flex-none" data-testid="prompt-card">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden">
        {/* Alert banners stacked above input */}
        {(error || renderError || blockedMessage) && (
          <div className="border-b border-slate-200">
            <AlertBanners
              error={error}
              renderError={renderError}
              blockedMessage={blockedMessage}
              lastFailedInput={lastFailedInput}
              onRetry={onRetry}
              onDismissError={onDismissError}
              onDismissRenderError={onDismissRenderError}
              onDismissBlocked={onDismissBlocked}
            />
          </div>
        )}

        {attachment && (
          <div className="px-3 pt-3">
            <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-slate-200 bg-slate-50 py-0.5 pl-2.5 pr-1 text-xs text-slate-700">
              <span className="truncate">{attachment.name}</span>
              <button
                type="button"
                onClick={onRemoveAttachment}
                disabled={locked}
                aria-label={t('chat.removeImage')}
                className="rounded-full p-0.5 text-slate-500 hover:bg-slate-200 hover:text-slate-800 disabled:opacity-40"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          </div>
        )}

        {/* Input row */}
        <form onSubmit={onSubmit} className="flex items-end gap-2 px-3 pb-2 pt-3">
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
              isConfigured ? t('chat.placeholder') : t('chat.placeholderUnconfigured')
            }
            title={t('chat.newlineHint')}
            aria-describedby="composer-hint"
            disabled={!isConfigured || locked}
            className="flex-1 min-h-10 max-h-32 resize-none overflow-y-auto text-sm bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-indigo-500 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed rounded-lg"
          />
          <span id="composer-hint" className="sr-only">
            {t('chat.newlineHint')}
          </span>
          <Button
            type="submit"
            aria-label={t('chat.send')}
            size="sm"
            disabled={!isConfigured || (!input.trim() && !attachment) || locked}
            className="bg-indigo-600 hover:bg-indigo-700 text-white px-3 flex items-center gap-2 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-lg focus-visible:ring-2"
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
                {t('common.cancel')}
              </Button>
            </>
          )}
        </form>

        {/* Footer: setup (attach, model) on the left, usage and diagram history on the right. */}
        <div className="flex items-center gap-2 border-t border-slate-100 px-3 py-2" data-testid="composer-footer">
          <div className="flex min-w-0 items-center gap-1.5">
            <button
              type="button"
              onClick={pickImage}
              disabled={!isConfigured || locked || vision === false}
              title={
                vision === false
                  ? t('chat.attachDisabledModel')
                  : vision === 'unknown'
                    ? t('chat.attachUnknown')
                    : t('chat.attachTitle')
              }
              aria-label={t('chat.attachAria')}
              className="flex-shrink-0 rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Paperclip className="h-4 w-4" />
            </button>
            {isConfigured && (
              <>
                <label htmlFor="model-float" className="text-xs font-medium text-slate-500 whitespace-nowrap">
                  <span className="composer-label-text">{t('chat.model')}</span>
                </label>
                <select
                  id="model-float"
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  disabled={locked}
                  title={selectedModelLabel}
                  className="min-w-0 max-w-[14rem] truncate rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-xs text-slate-800 hover:border-slate-200 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:text-slate-400"
                >
                  <option value="">{t('chat.defaultModel', { model: defaultModel })}</option>
                  {modelOptions.map(({ id, text }) => (
                    <option key={id} value={id}>
                      {text}
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>
          <div className="ml-auto flex flex-shrink-0 items-center gap-2">
            {usageLabel && (
              <span
                className="composer-wide-only shrink-0 text-[11px] tabular-nums text-slate-400"
                title={t('chat.usageTitle')}
              >
                {usageLabel}
              </span>
            )}
            {costLabel && (
              <span
                className="composer-wide-only shrink-0 text-[11px] tabular-nums text-slate-400"
                title={t('chat.costTitle')}
              >
                {costLabel}
              </span>
            )}
            {snapshotCount > 0 && (
              <button
                type="button"
                onClick={onRestore}
                disabled={locked}
                title={t('chat.undoTitle', { n: snapshotCount })}
                aria-label={t('chat.undoAria', { n: snapshotCount })}
                className="flex flex-shrink-0 items-center gap-1 rounded-md border border-slate-200 px-1.5 py-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span className="composer-wide-only text-xs">{t('chat.undoLabel')}</span>
                <span className="text-[10px] tabular-nums">{snapshotCount}</span>
              </button>
            )}
            {canRedo && (
              <button
                type="button"
                onClick={onRedo}
                disabled={locked}
                title={t('chat.redo')}
                aria-label={t('chat.redo')}
                className="flex-shrink-0 rounded-md border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {modelListFallback && isConfigured && (
          <p className="px-4 pb-2 text-[11px] text-amber-700">
            {t('chat.modelListFallback')}
          </p>
        )}
      </div>
    </div>
  );
}
