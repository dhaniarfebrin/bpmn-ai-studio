import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, ChevronDown, CircleAlert, Info, TriangleAlert, X } from 'lucide-react';
import { useT } from '@/i18n';

/*
 * One notice system for the canvas area.
 *  - Toasts: transient or action feedback (done, backup due, engine not changed). A column at the top
 *    right of the canvas, one card style (`NoticeCard`).
 *  - Issues: warnings about the document itself (import warnings, placeholders). One collapsible card
 *    at the top centre, one `IssueSection` per source, so they never pile up as separate banners.
 * Both layers belong to the canvas area, so they follow it when a sheet opens beside it.
 */

type SlotKind = 'toast' | 'issue';
type Slots = Record<SlotKind, HTMLElement | null>;

// Where each layer lives. undefined: no provider (unit tests), so a notice renders inline.
const NoticeSlotContext = createContext<Slots | undefined>(undefined);
const NoticeControlContext = createContext<{
  setSlot: (kind: SlotKind, slot: HTMLElement | null) => void;
  registerIssue: () => () => void;
  issueCount: number;
}>({ setSlot: () => {}, registerIssue: () => () => {}, issueCount: 0 });

export function NoticeProvider({ children }: { children: ReactNode }) {
  const [slots, setSlots] = useState<Slots>({ toast: null, issue: null });
  const [issueCount, setIssueCount] = useState(0);
  const setSlot = useCallback(
    (kind: SlotKind, slot: HTMLElement | null) => setSlots((prev) => (prev[kind] === slot ? prev : { ...prev, [kind]: slot })),
    [],
  );
  const registerIssue = useCallback(() => {
    setIssueCount((n) => n + 1);
    return () => setIssueCount((n) => n - 1);
  }, []);
  const control = useMemo(() => ({ setSlot, registerIssue, issueCount }), [setSlot, registerIssue, issueCount]);
  return (
    <NoticeControlContext.Provider value={control}>
      <NoticeSlotContext.Provider value={slots}>{children}</NoticeSlotContext.Provider>
    </NoticeControlContext.Provider>
  );
}

/** The two notice layers, drawn inside the canvas area: issues at the top centre, toasts at the top right. */
export function NoticeSlots() {
  const t = useT();
  const { setSlot, issueCount } = useContext(NoticeControlContext);
  const setIssueSlot = useCallback((el: HTMLElement | null) => setSlot('issue', el), [setSlot]);
  const setToastSlot = useCallback((el: HTMLElement | null) => setSlot('toast', el), [setSlot]);
  const [open, setOpen] = useState(true);
  // A new issue opens a folded banner again, so a fresh warning is never hidden.
  const [seen, setSeen] = useState(0);
  if (issueCount !== seen) {
    setSeen(issueCount);
    if (issueCount > seen) setOpen(true);
  }

  return (
    <div className="notice-layer pointer-events-none absolute z-40 flex flex-col items-center gap-2">
      <section
        hidden={issueCount === 0}
        aria-label={t('issues.title', { n: issueCount })}
        className="notice-in notice-issues pointer-events-auto w-full rounded-xl border border-slate-200/80 bg-white shadow-[0_4px_16px_rgba(15,23,42,0.10)]"
        data-testid="issues-banner"
      >
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-label={open ? t('issues.collapse') : t('issues.expand')}
          className="flex h-10 w-full items-center gap-2 rounded-xl px-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          <TriangleAlert className="h-4 w-4 shrink-0 text-amber-600" />
          <span className="flex-1 text-sm font-semibold text-slate-900">{t('issues.title', { n: issueCount })}</span>
          <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
        </button>
        <div hidden={!open} className="divide-y divide-slate-100 border-t border-slate-100" ref={setIssueSlot} />
      </section>
      <div
        ref={setToastSlot}
        className="notice-toasts flex w-full flex-col gap-2 overflow-y-auto p-4 -m-4"
        data-testid="notice-stack"
      />
    </div>
  );
}

/** Puts a notice into its layer; `order` ranks it (lower first), whatever order the owners mount in. */
export function Notice({ slot = 'toast', order, children }: { slot?: SlotKind; order: number; children: ReactNode }) {
  const slots = useContext(NoticeSlotContext);
  const { registerIssue } = useContext(NoticeControlContext);
  const target = slots?.[slot] ?? null;
  const counted = slot === 'issue' && target !== null;
  useEffect(() => (counted ? registerIssue() : undefined), [counted, registerIssue]);
  if (slots === undefined) return <>{children}</>;
  if (target === null) return null;
  return createPortal(
    <div className="pointer-events-auto shrink-0" style={{ order }}>
      {children}
    </div>,
    target,
  );
}

export type NoticeTone = 'success' | 'info' | 'warning' | 'error';

const TONE_ICON = {
  success: { Icon: CheckCircle2, color: 'text-emerald-600' },
  info: { Icon: Info, color: 'text-slate-500' },
  warning: { Icon: TriangleAlert, color: 'text-amber-600' },
  error: { Icon: CircleAlert, color: 'text-red-600' },
} as const;

/** The one toast card: tone icon, title, optional body and action, and a dismiss button. */
export function NoticeCard({
  tone,
  title,
  children,
  action,
  onDismiss,
  dismissLabel,
  role = 'status',
  testId,
}: {
  tone: NoticeTone;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  onDismiss: () => void;
  dismissLabel: string;
  role?: 'status' | 'alert';
  testId: string;
}) {
  const { Icon, color } = TONE_ICON[tone];
  return (
    <div
      role={role}
      aria-live={role === 'alert' ? 'assertive' : 'polite'}
      data-testid={testId}
      className="notice-in flex w-full items-start gap-3 rounded-xl border border-slate-200/80 bg-white py-3 pl-4 pr-2 shadow-[0_4px_16px_rgba(15,23,42,0.10)]"
    >
      <Icon data-icon={tone} className={`mt-0.5 h-4 w-4 shrink-0 ${color}`} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold leading-5 text-slate-900">{title}</p>
        {children && <div className="mt-0.5 text-sm leading-5 text-slate-600">{children}</div>}
        {action && <div className="mt-2">{action}</div>}
      </div>
      <DismissButton onClick={onDismiss} label={dismissLabel} />
    </div>
  );
}

export function DismissButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="-mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
    >
      <X className="h-4 w-4" />
    </button>
  );
}

/** One source of document warnings inside the issues card. */
export function IssueSection({
  title,
  children,
  onDismiss,
  dismissLabel,
  testId,
}: {
  title: string;
  children?: ReactNode;
  onDismiss?: () => void;
  dismissLabel?: string;
  testId: string;
}) {
  return (
    <div data-testid={testId} className="flex items-start gap-2 py-2.5 pl-4 pr-2">
      <div className="min-w-0 flex-1 text-xs leading-5 text-slate-600">
        <p className="text-sm font-medium leading-5 text-slate-900">{title}</p>
        {children}
      </div>
      {onDismiss && dismissLabel && <DismissButton onClick={onDismiss} label={dismissLabel} />}
    </div>
  );
}
