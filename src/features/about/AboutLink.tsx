import { useState } from 'react';
import { useT } from '@/i18n';
import { AboutDialog } from './AboutDialog';

/** A small link-styled button that owns an About dialog, for pages without a menu. */
export function AboutLink({ className }: { className?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={className ?? 'text-xs text-slate-500 underline-offset-2 hover:underline'}
        data-testid="about-link"
      >
        {t('about.link')}
      </button>
      <AboutDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
