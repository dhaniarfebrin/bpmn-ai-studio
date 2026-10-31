import { useLayoutEffect, useRef } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useNoticeControl } from '@/components/noticeContext';
import { useT } from '@/i18n';

/**
 * Document issues in the top-left cluster: a warning chip with the count (or "2 placeholders" when that is the
 * only issue). It toggles the issues popover that the notice layer draws under it. Absent without issues.
 */
export function IssuesChip() {
  const t = useT();
  const { issueCount, issueLabel, issuesOpen, setIssuesOpen, setChipLeft } = useNoticeControl();
  const ref = useRef<HTMLButtonElement>(null);
  const shown = issueCount > 0;

  // The popover hangs from the chip, which moves with the diagram name and the engine value.
  useLayoutEffect(() => {
    const chip = ref.current;
    if (!chip) return;
    const update = () => setChipLeft(Math.round(chip.getBoundingClientRect().left));
    update();
    window.addEventListener('resize', update);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    if (chip.parentElement) observer?.observe(chip.parentElement);
    return () => {
      window.removeEventListener('resize', update);
      observer?.disconnect();
    };
  }, [shown, setChipLeft]);

  if (!shown) return null;
  return (
    <button
      ref={ref}
      type="button"
      className="fl-chip warn issues-chip"
      aria-expanded={issuesOpen}
      title={issuesOpen ? t('issues.collapse') : t('issues.expand')}
      onClick={() => setIssuesOpen(!issuesOpen)}
      data-testid="issues-chip"
    >
      <TriangleAlert className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      {issueLabel}
    </button>
  );
}
