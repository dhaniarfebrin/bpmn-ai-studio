import { useEffect } from 'react';
import { ArrowUp, ChevronDown, Plus, Redo2, Undo2, X } from 'lucide-react';
import { Textarea } from '@/components/ui/textarea';
import { AlertBanners } from './AlertBanners';
import type { ModelOption } from '@/lib/providerModels';
import type { Vision } from '@/lib/modelCatalog';
import type { ImageAttachment } from '../imageAttachment';
import { MAX_SELECTION_CHIPS } from '@/lib/selectionContext';
import { useAppStore } from '@/store/useAppStore';
import { CHATGPT_USAGE_URL } from '@/lib/chatgpt/status';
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
  /** Canvas items the request will be about; `id` is the canvas id. Hidden while an image is attached. */
  selection?: { id: string; label: string }[];
  /** Deselects one item on the canvas. */
  onDeselect?: (id: string) => void;
  /** What a request is about when nothing is selected: the decision open in the Decisions workspace. Not a chip. */
  contextHint?: string;
  // Banner props
  error: Error | null;
  renderError: string | null;
  blockedMessage: string | null;
  lastFailedInput: string | null;
  onRetry: () => void;
  onDismissError: () => void;
  onDismissRenderError: () => void;
  onDismissBlocked: () => void;
  /** Opens the own-key wizard (next to a Studio AI limit). */
  onOpenConnect?: () => void;
  /** Studio AI messages left today, from the server; null when not on Studio or not read yet. */
  studioLeft?: { remaining: number; limit: number } | null;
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
  selection = [],
  onDeselect,
  contextHint,
  error,
  renderError,
  blockedMessage,
  lastFailedInput,
  onRetry,
  onDismissError,
  onDismissRenderError,
  onDismissBlocked,
  onOpenConnect,
  studioLeft = null,
}: ComposerProps) {
  const t = useT();
  // An image replaces the diagram, so the selection is not sent with it and its chips are hidden.
  const chips = attachment ? [] : selection;
  const shownChips = chips.slice(0, MAX_SELECTION_CHIPS);
  const hiddenChips = chips.slice(MAX_SELECTION_CHIPS);
  // A request, or the canvas toolbar's Tidy layout, holds the assistant: input, undo and redo wait.
  const assistantBusy = useAppStore((state) => state.assistantBusy);
  // Only the local build can have this provider selected.
  const usesChatgpt = useAppStore((state) => state.provider === 'chatgpt');
  const chatgptNoticeSeen = useAppStore((state) => state.chatgptNoticeSeen);
  const acknowledgeChatgptNotice = useAppStore((state) => state.acknowledgeChatgptNotice);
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

  const iconButton = 'fl-btn icon h-7 !w-7 flex-none';

  return (
    <div className="flex-none" data-testid="prompt-card">
      {/* Alert banners sit above the input as one quiet card */}
      {(error || renderError || blockedMessage) && (
        <div className="mx-3 mb-2 overflow-hidden rounded-nested border border-hair [&>*:last-child]:border-b-0">
          <AlertBanners
            error={error}
            renderError={renderError}
            blockedMessage={blockedMessage}
            lastFailedInput={lastFailedInput}
            onRetry={onRetry}
            onDismissError={onDismissError}
            onDismissRenderError={onDismissRenderError}
            onDismissBlocked={onDismissBlocked}
            onOpenConnect={onOpenConnect}
          />
        </div>
      )}

      {/* A nested card: borderless input on top, a row of small ghost controls underneath. */}
      <form onSubmit={onSubmit} className="assistant-composer">
        {attachment && (
          <div className="pb-2">
            <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-surface-3 py-0.5 pl-2.5 pr-1 text-xs text-slate-600">
              <span className="truncate">{attachment.name}</span>
              <button
                type="button"
                onClick={onRemoveAttachment}
                disabled={locked}
                aria-label={t('chat.removeImage')}
                className="rounded-full p-0.5 text-slate-500 hover:bg-hair-2 hover:text-slate-800 disabled:opacity-40"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          </div>
        )}

        {chips.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 pb-2" data-testid="selection-chips">
            <span className="text-xs text-slate-500">{t('chat.selection.label')}</span>
            {shownChips.map((chip) => (
              <span
                key={chip.id}
                className="inline-flex max-w-full items-center gap-1 rounded-full bg-surface-3 py-0.5 pl-2.5 pr-1 text-xs text-slate-600"
              >
                <span className="truncate">{chip.label}</span>
                <button
                  type="button"
                  onClick={() => onDeselect?.(chip.id)}
                  disabled={locked}
                  aria-label={t('chat.selection.remove', { name: chip.label })}
                  className="rounded-full p-0.5 text-slate-500 hover:bg-hair-2 hover:text-slate-800 disabled:opacity-40"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            {hiddenChips.length > 0 && (
              <span
                className="inline-flex items-center rounded-full bg-surface-3 px-2 py-0.5 text-xs text-slate-600"
                title={hiddenChips.map((chip) => chip.label).join(', ')}
              >
                {t('chat.selection.more', { n: hiddenChips.length })}
              </span>
            )}
          </div>
        )}

        {chips.length === 0 && !attachment && contextHint && (
          <div className="truncate pb-2 text-xs text-slate-500" data-testid="selection-context">
            {t('chat.selection.in', { name: contextHint })}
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
          placeholder={
            !isConfigured
              ? t('chat.placeholderUnconfigured')
              : isLoading
                ? t('chat.working')
                : chips.length > 0
                  ? t('chat.placeholderSelection')
                  : t('chat.placeholder')
          }
          title={t('chat.newlineHint')}
          aria-describedby="composer-hint"
          disabled={!isConfigured || locked}
          className="block max-h-32 min-h-[44px] resize-none overflow-y-auto rounded-none border-0 bg-transparent p-0 text-[14px] leading-normal text-slate-900 shadow-none placeholder:text-slate-400 focus:border-0 focus:outline-none focus:ring-0 disabled:cursor-not-allowed disabled:bg-transparent disabled:text-slate-500 disabled:opacity-100"
        />
        <span id="composer-hint" className="sr-only">
          {t('chat.newlineHint')}
        </span>

        {/* Footer: attach and model on the left; undo, redo and send on the right. */}
        <div className="mt-1 flex items-center gap-1" data-testid="composer-footer">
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
                className="assistant-model"
              >
                <option value="">{t('chat.defaultModel', { model: defaultModel })}</option>
                {modelOptions.map(({ id, text }) => (
                  <option key={id} value={id}>
                    {text}
                  </option>
                ))}
              </select>
              <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-600" />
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
                className="fl-btn h-7 gap-1.5 px-2 text-[12.5px]"
              >
                <Undo2 className="h-3.5 w-3.5" />
                <span className="tabular-nums">{snapshotCount}</span>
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
            {isLoading ? (
              <button
                type="button"
                onClick={onCancel}
                title={t('common.cancel')}
                aria-label={t('common.cancel')}
                className="assistant-send stop"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor" stroke="currentColor" strokeWidth={1.75} strokeLinejoin="round">
                  <rect x="7" y="7" width="10" height="10" rx="2" />
                </svg>
              </button>
            ) : (
              <button
                type="submit"
                aria-label={t('chat.send')}
                title={t('chat.send')}
                disabled={!isConfigured || (!input.trim() && !attachment) || locked}
                className="assistant-send"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </form>

      {/* A fixed-height meta line (tokens, cost), empty until the first request: the box never changes height. */}
      <p className="-mt-1.5 mb-2 flex h-[17px] items-center justify-center gap-x-1.5 truncate text-[11.5px] tabular-nums text-slate-400">
        {studioLeft && (
          <>
            <span data-testid="studio-quota" title={t('chat.studioLeftTitle')}>
              {t('chat.studioLeft', { remaining: studioLeft.remaining, limit: studioLeft.limit })}
            </span>
            {(usageLabel || costLabel) && <span aria-hidden="true">·</span>}
          </>
        )}
        {usageLabel && <span title={t('chat.usageTitle')}>{usageLabel}</span>}
        {usageLabel && costLabel && <span aria-hidden="true">·</span>}
        {costLabel && <span title={t('chat.costTitle')}>{costLabel}</span>}
      </p>
      {usesChatgpt && isConfigured && (
        <p className="-mt-1.5 mb-2 flex flex-wrap items-center justify-center gap-x-2 text-[11.5px] text-slate-500">
          <span>{t(chatgptNoticeSeen ? 'chatgpt.using' : 'chatgpt.notice')}</span>
          <a href={CHATGPT_USAGE_URL} target="_blank" rel="noreferrer" className="font-medium text-indigo-600 hover:text-indigo-800">
            {t('chatgpt.manageUsage')}
          </a>
          {!chatgptNoticeSeen && (
            <button type="button" onClick={acknowledgeChatgptNotice} className="font-medium text-indigo-600 hover:text-indigo-800">
              {t('chatgpt.gotIt')}
            </button>
          )}
        </p>
      )}
      {modelListFallback && isConfigured && (
        <p className="-mt-1 px-4 pb-2 text-[11px] leading-4 text-amber-700">{t('chat.modelListFallback')}</p>
      )}
    </div>
  );
}
