import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode, RefObject, UIEvent } from 'react';
import { Maximize2, MessageSquare, Minimize2, PanelLeftClose } from 'lucide-react';
import { SparkIcon } from './SparkIcon';
import { ChatMessagesArea } from './ChatMessagesArea';
import { EmptyState } from './EmptyState';
import type { ChatMessage } from '../types';
import type { Finding } from '../submit/findings';
import { useT } from '@/i18n';
import { useAppStore } from '@/store/useAppStore';

const MIN_WIDTH = 320;
const WIDTH_STEP = 16;
// The card leaves reading mode or slides away in about 200ms: the canvas is measured after that.
const SETTLE_MS = 260;

const onResize = (notify: () => void) => {
  window.addEventListener('resize', notify);
  return () => window.removeEventListener('resize', notify);
};

/**
 * The dragged width of the docked Assistant: applied as the `--left-w` token (the palette and the workspaces
 * follow it), and the props of its resize handle. The drawer ignores it.
 */
function useAssistantWidth(dockRef: RefObject<HTMLElement | null>, narrow: boolean) {
  const stored = useAppStore((state) => state.assistantWidth);
  const setStored = useAppStore((state) => state.setAssistantWidth);
  // While dragging the width lives here; the store (and localStorage) takes it on release.
  const [drag, setDrag] = useState<number | null>(null);
  const start = useRef<{ x: number; width: number } | null>(null);
  const [dockWidth, setDockWidth] = useState(0);
  const viewport = useSyncExternalStore(onResize, () => window.innerWidth);
  const max = Math.max(MIN_WIDTH, Math.floor(Math.min(560, viewport * 0.4)));
  const clamp = (width: number) => Math.min(max, Math.max(MIN_WIDTH, Math.round(width)));
  const chosen = drag ?? stored;
  const applied = narrow || chosen === null ? null : clamp(chosen);

  // The one place that sets the token; without it the media-query defaults apply.
  useLayoutEffect(() => {
    if (applied === null) return;
    const root = document.documentElement;
    root.style.setProperty('--left-w', `${applied}px`);
    return () => void root.style.removeProperty('--left-w');
  }, [applied]);

  const resizing = drag !== null;
  useLayoutEffect(() => {
    if (!resizing) return;
    const root = document.documentElement;
    root.dataset.resizing = 'true';
    return () => void delete root.dataset.resizing;
  }, [resizing]);

  // The default width is a CSS token, so the handle's value is read from the dock.
  useEffect(() => {
    const dock = dockRef.current;
    if (!dock || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setDockWidth(dock.offsetWidth));
    observer.observe(dock);
    return () => observer.disconnect();
  }, [dockRef]);

  const current = () => clamp(chosen ?? (dockRef.current?.offsetWidth || 360));
  const release = () => {
    start.current = null;
    if (drag !== null) setStored(drag);
    setDrag(null);
  };

  return {
    'aria-valuemin': MIN_WIDTH,
    'aria-valuemax': max,
    'aria-valuenow': clamp(chosen ?? (dockWidth || 360)),
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.focus();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      start.current = { x: event.clientX, width: current() };
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const from = start.current;
      // A click without movement keeps the default width.
      if (from && (drag !== null || event.clientX !== from.x)) setDrag(clamp(from.width + event.clientX - from.x));
    },
    onPointerUp: release,
    onPointerCancel: release,
    onLostPointerCapture: release,
    onDoubleClick: () => setStored(null),
    onKeyDown: (event: KeyboardEvent) => {
      const next = {
        ArrowLeft: current() - WIDTH_STEP,
        ArrowRight: current() + WIDTH_STEP,
        Home: MIN_WIDTH,
        End: max,
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      setStored(clamp(next));
    },
  };
}

interface AssistantSheetProps {
  open: boolean;
  /** Cannot be minimized now (an empty start: the composer is the only way in). */
  forced: boolean;
  /** Below 1024px: an overlay drawer with a scrim. */
  narrow: boolean;
  unread: boolean;
  shortcutLabel: string;
  onOpen: () => void;
  onClose: () => void;
  onAskAi: () => void;
  messages: ChatMessage[];
  isLoading: boolean;
  progress?: string | null;
  /** The answer while it is written. */
  draft?: string;
  revealStatus?: string | null;
  onSkipReveal?: () => void;
  /** The diagram is still empty: with no conversation the sheet offers examples and templates. */
  showExamples: boolean;
  onPickOption: (prompt: string, option: string) => void;
  onPickSuggestion?: (text: string) => void;
  /** Shows a finding's step on the canvas; false when it is gone. */
  onShowStep?: (id: string) => boolean;
  onApplyFinding?: (finding: Finding) => void;
  onPickExample: (text: string) => void;
  onInterview?: () => void;
  onTemplate: (id: string) => void;
  /** The composer, docked at the bottom of the sheet. */
  children: ReactNode;
}

/**
 * The Assistant: a floating card on the left that holds the conversation with the composer docked at its bottom.
 * Minimized, it is a small floating pill with two buttons (open, ask). Below 1024px it is a drawer over the canvas.
 */
export function AssistantSheet({
  open,
  forced,
  narrow,
  unread,
  shortcutLabel,
  onOpen,
  onClose,
  onAskAi,
  messages,
  isLoading,
  progress,
  draft,
  revealStatus,
  onSkipReveal,
  showExamples,
  onPickOption,
  onPickSuggestion,
  onShowStep,
  onApplyFinding,
  onPickExample,
  onInterview,
  onTemplate,
  children,
}: AssistantSheetProps) {
  const t = useT();
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const railOpenRef = useRef<HTMLButtonElement>(null);
  const dockRef = useRef<HTMLElement>(null);
  const resizer = useAssistantWidth(dockRef, narrow);
  const reading = useAppStore((state) => state.assistantReading) && !narrow;
  const setReading = useAppStore((state) => state.setAssistantReading);

  // Scrolling up stops following the conversation; the bottom, a sent message or reopening the panel resumes it.
  const followRef = useRef(true);
  const scrollTopRef = useRef(0);
  const noteScroll = (list: HTMLElement) => {
    const gap = list.scrollHeight - list.scrollTop - list.clientHeight;
    // Only a move up stops it: our own smooth scroll reports positions above the bottom on its way down.
    if (list.scrollTop < scrollTopRef.current && gap > 1) followRef.current = false;
    else if (gap <= 8) followRef.current = true;
    scrollTopRef.current = list.scrollTop;
  };
  const onListScroll = (event: UIEvent<HTMLDivElement>) => {
    const list = event.target as HTMLElement;
    // A wide table or code block in a reply scrolls too.
    if (list === messagesEndRef.current?.parentElement) noteScroll(list);
  };
  useEffect(() => {
    followRef.current = true;
  }, [open]);
  useEffect(() => {
    const last = messages[messages.length - 1];
    // A cancel marks the last user message: that is not a send.
    if (last?.role === 'user' && !last.cancelled) followRef.current = true;
  }, [messages]);

  // Follow the conversation: a new message or the loading row scrolls into view. Scroll the list itself:
  // scrollIntoView would also scroll the overflow:hidden canvas area and shift the notices up under the top bar.
  useEffect(() => {
    const list = messagesEndRef.current?.parentElement;
    if (!open || !list || !followRef.current) return;
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    list.scrollTo?.({ top: list.scrollHeight, behavior: calm ? 'auto' : 'smooth' });
  }, [open, messages, isLoading, revealStatus]);
  // The draft grows many times a second: no animation. The position is read first, because new text can come before the
  // browser reports the user's scroll.
  useEffect(() => {
    const list = messagesEndRef.current?.parentElement;
    if (!draft || !open || !list) return;
    noteScroll(list);
    if (!followRef.current) return;
    list.scrollTo?.({ top: list.scrollHeight, behavior: 'instant' });
    scrollTopRef.current = list.scrollTop;
  }, [open, draft]);

  const close = () => {
    onClose();
    railOpenRef.current?.focus();
  };

  // The canvas must be in sight before it pans: reading mode ends, and the drawer closes.
  const showStep = (id: string) => {
    if (!onShowStep) return false;
    if (!reading && !narrow) return onShowStep(id);
    if (reading) setReading(false);
    if (narrow) close();
    return new Promise<boolean>((resolve) => window.setTimeout(() => resolve(onShowStep(id)), SETTLE_MS));
  };

  return (
    <aside
      ref={dockRef}
      className="assistant-dock"
      data-reading={reading}
      data-open={open}
      data-narrow={narrow}
      data-testid="assistant-dock"
    >
      {narrow && open && <div className="assistant-scrim" onClick={close} aria-hidden="true" data-testid="assistant-scrim" />}

      <nav className="assistant-rail fl-pill" aria-label={t('chat.rail')} data-testid="assistant-rail" data-chrome="left">
        <button
          ref={railOpenRef}
          type="button"
          onClick={onOpen}
          className="fl-btn icon"
          aria-label={t('chat.expandPanel')}
          aria-expanded={open}
          aria-controls="assistant-panel-body"
          title={t('chat.expandPanel')}
        >
          <MessageSquare className="h-[18px] w-[18px]" />
          {unread && (
            <span className="assistant-unread" data-testid="assistant-unread" role="img" aria-label={t('chat.unread')} />
          )}
        </button>
        <div className="fl-sep" aria-hidden="true" />
        <button
          type="button"
          onClick={onAskAi}
          className="fl-btn font-semibold text-[var(--accent)] hover:text-[var(--accent)]"
          aria-label={t('chat.askAi')}
          title={t('chat.askAiTitle', { key: shortcutLabel })}
        >
          <SparkIcon />
          {t('chat.askAi')}
          <span className="fl-kbd">{shortcutLabel}</span>
        </button>
      </nav>

      <section
        id="assistant-panel-body"
        role="region"
        aria-label={t('chat.assistant')}
        data-testid="assistant-panel"
        data-chrome="left"
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.defaultPrevented) return;
          if (!reading && forced) return;
          event.stopPropagation();
          if (reading) setReading(false);
          else close();
        }}
        className="assistant-sheet fl-card"
      >
        <header className="flex h-[52px] flex-none items-center justify-between pl-[18px] pr-2.5">
          <h2 className="fl-title text-slate-900">{t('chat.assistant')}</h2>
          <div className="flex items-center">
            {!narrow && (
              <button
                type="button"
                onClick={() => setReading(!reading)}
                className="fl-btn icon"
                aria-pressed={reading}
                aria-label={t(reading ? 'chat.readingOff' : 'chat.readingOn')}
                title={t(reading ? 'chat.readingOff' : 'chat.readingOn')}
              >
                {reading ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
              </button>
            )}
            {!forced && (
              <button
                type="button"
                onClick={close}
                className="fl-btn icon"
                aria-label={t('chat.collapsePanel')}
                title={t('chat.collapsePanel')}
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            )}
          </div>
        </header>

        {showExamples ? (
          <EmptyState onPick={onPickExample} onInterview={onInterview} onTemplate={onTemplate} />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col" onScrollCapture={onListScroll}>
            <ChatMessagesArea
              messages={messages}
              isLoading={isLoading}
              progress={progress}
              draft={draft}
              revealStatus={revealStatus}
              onSkipReveal={onSkipReveal}
              messagesEndRef={messagesEndRef}
              onPickOption={onPickOption}
              onPickSuggestion={onPickSuggestion}
              onShowStep={showStep}
              onApplyFinding={onApplyFinding}
            />
          </div>
        )}

        {children}
      </section>

      {open && !narrow && !reading && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t('chat.resizePanel')}
          aria-controls="assistant-panel-body"
          tabIndex={0}
          className="assistant-resize"
          data-testid="assistant-resize"
          {...resizer}
        />
      )}
    </aside>
  );
}
