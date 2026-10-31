import { useEffect } from 'react';
import { ArrowUp, ChevronDown, Plus, Redo2, Undo2, X } from 'lucide-react';
import { Textarea } from '@/components/ui/textarea';
import { AlertBanners } from './AlertBanners';
import type { ModelOption } from '@/lib/providerModels';
import type { Vision } from '@/lib/modelCatalog';
import type { ImageAttachment } from '../imageAttachment';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/i18n';

const MAX_PROMPT_HEIGHT = 128;

interface ComposerProps {
  input: string;
  setInput: (val: string) => void;
  selectedModel: string;
  setSelectedModel: (val: string) => void;
  isLoading: boolean;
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

export function Composer({
  input,
  setInput,
  selectedModel,
  setSelectedModel,
  isLoading,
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
}: ComposerProps) {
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

  const iconButton =
    'flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-500';

  return (
    <div className="flex-none px-3 pt-1" data-testid="prompt-card">
      {/* Alert banners sit above the input as one quiet card */}
      {(error || renderError || blockedMessage) && (
        <div className="mb-2 overflow-hidden rounded-xl border border-slate-200 [&>*:last-child]:border-b-0">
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

      {/* One rounded container: borderless input on top, a row of small ghost controls underneath. */}
      <form
        onSubmit={onSubmit}
        className="rounded-2xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-shadow focus-within:border-indigo-300 focus-within:shadow-[0_0_0_3px_rgba(99,102,241,0.12)] motion-reduce:transition-none"
      >
        {attachment && (
          <div className="px-3 pt-3">
            <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-slate-100 py-0.5 pl-2.5 pr-1 text-xs text-slate-700">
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
          placeholder={isConfigured ? t('chat.placeholder') : t('chat.placeholderUnconfigured')}
          title={t('chat.newlineHint')}
          aria-describedby="composer-hint"
          disabled={!isConfigured || locked}
          className="max-h-32 min-h-[2.75rem] resize-none overflow-y-auto rounded-2xl border-0 bg-transparent px-4 pb-1 pt-3 text-sm leading-6 text-slate-900 shadow-none placeholder:text-slate-400 focus:border-0 focus:outline-none focus:ring-0 disabled:cursor-not-allowed disabled:bg-transparent disabled:text-slate-500 disabled:opacity-100"
        />
        <span id="composer-hint" className="sr-only">
          {t('chat.newlineHint')}
        </span>

        {/* Footer: attach and model on the left; undo, redo and send on the right. */}
        <div className="flex items-center gap-1 px-2 pb-2 pt-1" data-testid="composer-footer">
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
            className={iconButton}
          >
            <Plus className="h-4 w-4" />
          </button>
          {isConfigured && (
            <div className="relative min-w-0 max-w-[12rem]">
              <label htmlFor="model-float" className="sr-only">
                {t('chat.model')}
              </label>
              <select
                id="model-float"
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                disabled={locked}
                title={selectedModelLabel}
                className="h-8 w-full cursor-pointer appearance-none truncate rounded-full bg-transparent pl-3 pr-7 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:bg-transparent"
              >
                <option value="">{t('chat.defaultModel', { model: defaultModel })}</option>
                {modelOptions.map(({ id, text }) => (
                  <option key={id} value={id}>
                    {text}
                  </option>
                ))}
              </select>
              <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            </div>
          )}
          <div className="ml-auto flex flex-shrink-0 items-center gap-0.5">
            {snapshotCount > 0 && (
              <button
                type="button"
                onClick={onRestore}
                disabled={locked}
                title={t('chat.undoTitle', { n: snapshotCount })}
                aria-label={t('chat.undoAria', { n: snapshotCount })}
                className="flex h-8 flex-shrink-0 items-center gap-1 rounded-full pl-2 pr-2.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-500"
              >
                <Undo2 className="h-4 w-4" />
                <span className="text-xs font-medium tabular-nums">{snapshotCount}</span>
              </button>
            )}
            {canRedo && (
              <button
                type="button"
                onClick={onRedo}
                disabled={locked}
                title={t('chat.redo')}
                aria-label={t('chat.redo')}
                className={iconButton}
              >
                <Redo2 className="h-4 w-4" />
              </button>
            )}
            {isLoading && (
              <button
                type="button"
                onClick={onCancel}
                className="ml-1 h-8 flex-shrink-0 rounded-full bg-slate-100 px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                {t('common.cancel')}
              </button>
            )}
            <button
              type="submit"
              aria-label={t('chat.send')}
              title={t('chat.send')}
              disabled={!isConfigured || (!input.trim() && !attachment) || locked}
              className="ml-1 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white transition-colors hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          </div>
        </div>
      </form>

      {/* A fixed-height meta line (tokens, cost), empty until the first request: the box never changes height. */}
      <p className="flex h-7 items-center justify-center gap-x-2 truncate text-[11px] tabular-nums text-slate-400">
        {usageLabel && <span title={t('chat.usageTitle')}>{usageLabel}</span>}
        {costLabel && <span title={t('chat.costTitle')}>{costLabel}</span>}
      </p>
      {modelListFallback && isConfigured && (
        <p className="-mt-1 px-1 pb-2 text-[11px] leading-4 text-amber-700">{t('chat.modelListFallback')}</p>
      )}
    </div>
  );
}
