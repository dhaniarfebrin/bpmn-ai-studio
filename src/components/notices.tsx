import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, CircleAlert, Info, TriangleAlert, X } from 'lucide-react';
import { useT } from '@/i18n';
import {
  NoticeControlContext,
  NoticeSlotContext,
  useNoticeControl,
  type SlotKind,
  type Slots,
} from './noticeContext';

/*
 * One notice system for the canvas area.
 *  - Toasts: transient or action feedback (done, backup due, engine not changed). Snackbars stacked at the
 *    bottom centre of the free canvas, one card style (`NoticeCard`).
 *  - Issues: warnings about the document itself (import warnings, placeholders). A chip in the top-left
 *    cluster (`IssuesChip`) with a popover under it, one `IssueSection` per source, so they never pile up as
 *    separate banners. The popover opens by itself when a new issue arrives; its x folds it back to the chip.
 * Both layers belong to the canvas area, so they follow it when a card opens beside it.
 */

export function NoticeProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const [slots, setSlots] = useState<Slots>({ toast: null, issue: null });
  const [issues, setIssues] = useState<ReadonlyMap<number, { label?: string; count: number }>>(() => new Map());
  const [issuesOpen, setIssuesOpen] = useState(true);
  const [chipLeft, setChipLeft] = useState(0);
  const nextId = useRef(0);
  const setSlot = useCallback(
    (kind: SlotKind, slot: HTMLElement | null) => setSlots((prev) => (prev[kind] === slot ? prev : { ...prev, [kind]: slot })),
    [],
  );
  const registerIssue = useCallback((label?: string, count = 1) => {
    const id = nextId.current++;
    setIssues((prev) => new Map(prev).set(id, { label, count }));
    return () =>
      setIssues((prev) => {
        const next = new Map(prev);
        next.delete(id);
        return next;
      });
  }, []);
  const issueCount = [...issues.values()].reduce((sum, section) => sum + section.count, 0);
  // A new issue opens a folded popover again, so a fresh warning is never hidden.
  const [seen, setSeen] = useState(0);
  if (issueCount !== seen) {
    setSeen(issueCount);
    if (issueCount > seen) setIssuesOpen(true);
  }
  const onlyLabel = issues.size === 1 ? [...issues.values()][0].label : undefined;
  const issueLabel = issueCount === 0 ? '' : (onlyLabel ?? t('issues.title', { n: issueCount }));
  const control = useMemo(
    () => ({ setSlot, registerIssue, issueCount, issueLabel, issuesOpen, setIssuesOpen, chipLeft, setChipLeft }),
    [setSlot, registerIssue, issueCount, issueLabel, issuesOpen, chipLeft],
  );
  return (
    <NoticeControlContext.Provider value={control}>
      <NoticeSlotContext.Provider value={slots}>{children}</NoticeSlotContext.Provider>
    </NoticeControlContext.Provider>
  );
}

/** The two notice layers, drawn inside the canvas area: the issues popover under the chip, the snackbars at the bottom centre. */
export function NoticeSlots() {
  const t = useT();
  const { setSlot, issueCount, issuesOpen, setIssuesOpen, chipLeft } = useNoticeControl();
  const setIssueSlot = useCallback((el: HTMLElement | null) => setSlot('issue', el), [setSlot]);
  const setToastSlot = useCallback((el: HTMLElement | null) => setSlot('toast', el), [setSlot]);

  return (
    <>
      {/* Folded, the sections stay mounted so their own state (an open list) survives. */}
      <section
        hidden={issueCount === 0 || !issuesOpen}
        aria-label={t('issues.title', { n: issueCount })}
        className="notice-in issues-pop"
        data-chrome="top"
        style={{ '--issues-chip-left': `${chipLeft}px` } as CSSProperties}
        data-testid="issues-banner"
      >
        <header className="issues-pop-head">
          <TriangleAlert className="issues-pop-icon" strokeWidth={1.75} />
          <span className="issues-pop-title">{t('issues.title', { n: issueCount })}</span>
          <button
            type="button"
            onClick={() => setIssuesOpen(false)}
            aria-label={t('issues.collapse')}
            title={t('issues.collapse')}
            className="notice-x"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </header>
        <div className="issues-pop-body" ref={setIssueSlot} />
      </section>
      <div className="notice-layer pointer-events-none absolute z-40">
        <div ref={setToastSlot} className="notice-toasts" data-testid="notice-stack" />
      </div>
    </>
  );
}

/** Puts a notice into its layer; `order` ranks it (lower first), whatever order the owners mount in. */
export function Notice({
  slot = 'toast',
  order,
  label,
  count = 1,
  children,
}: {
  slot?: SlotKind;
  order: number;
  /** Issues only: the chip text while this is the only issue, e.g. "2 placeholders". */
  label?: string;
  /** Issues only: how many items this section lists, so "Issues (n)" counts items, not sections. */
  count?: number;
  children: ReactNode;
}) {
  const slots = useContext(NoticeSlotContext);
  const { registerIssue } = useNoticeControl();
  const target = slots?.[slot] ?? null;
  const counted = slot === 'issue' && target !== null;
  useEffect(() => (counted ? registerIssue(label, count) : undefined), [counted, registerIssue, label, count]);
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
  success: Check,
  info: Info,
  warning: TriangleAlert,
  error: CircleAlert,
} as const;

/** The one snackbar: tone icon, title, optional body and action, and a dismiss button. */
export function NoticeCard({
  tone,
  title,
  children,
  action,
  onDismiss,
  dismissLabel,
  role = 'status',
  testId,
  fullText,
}: {
  tone: NoticeTone;
  title: string;
  children?: ReactNode;
  /** The whole message, shown as a tooltip when the line is cut short. */
  fullText?: string;
  action?: ReactNode;
  onDismiss: () => void;
  dismissLabel: string;
  role?: 'status' | 'alert';
  testId: string;
}) {
  const Icon = TONE_ICON[tone];
  return (
    <div
      role={role}
      aria-live={role === 'alert' ? 'assertive' : 'polite'}
      data-testid={testId}
      data-tone={tone}
      data-chrome="bottom"
      className="notice-in snack"
    >
      <Icon data-icon={tone} className="snack-icon" strokeWidth={1.75} />
      {/* One flowing line as in the mockup ("Diagram updated · 3 changes"); a longer body wraps under it. */}
      <p className="snack-text" title={fullText ?? (typeof children === 'string' ? `${title} · ${children}` : undefined)}>
        <span className="snack-title">{title}</span>
        {children && <span className="snack-body">{children}</span>}
      </p>
      {action}
      <DismissButton onClick={onDismiss} label={dismissLabel} />
    </div>
  );
}

/** The action of a snackbar: an accent text button, like "View in Assistant". */
export function NoticeAction({ onClick, children, testId }: { onClick: () => void; children: ReactNode; testId?: string }) {
  return (
    <button type="button" onClick={onClick} className="fl-btn snack-action" data-testid={testId}>
      {children}
    </button>
  );
}

export function DismissButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className="notice-x">
      <X className="h-3.5 w-3.5" strokeWidth={1.75} />
    </button>
  );
}

/** One source of document warnings inside the issues popover. */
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
    <div data-testid={testId} className="issue-section">
      <div className="issue-section-text">
        <p className="issue-section-title">{title}</p>
        {children}
      </div>
      {onDismiss && dismissLabel && <DismissButton onClick={onDismiss} label={dismissLabel} />}
    </div>
  );
}
