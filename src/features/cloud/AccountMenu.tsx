import { useEffect, useRef, useState } from 'react';
import { Info, LogOut, User } from 'lucide-react';
import { useT } from '@/i18n';
import { AboutDialog } from '@/features/about/AboutDialog';

const ICON = 'h-4 w-4 shrink-0';

/** The account button of the top bar: signed-in email, About and Sign out. Same open/close pattern as ExportMenu. */
export function AccountMenu({ email, onSignOut }: { email: string | null; onSignOut: () => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="fl-btn icon"
        title={t('cloud.menu.account')}
        aria-label={t('cloud.menu.account')}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="cloud-account"
      >
        <User className={ICON} />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-50 mt-1 min-w-48 rounded-md border border-slate-200 bg-white py-1 text-sm shadow-lg"
          data-testid="cloud-account-menu"
        >
          <div role="menuitem" aria-disabled="true" className="truncate px-3 py-1.5 text-xs text-slate-500">
            {t('cloud.account', { email: email ?? t('cloud.accountUnknown') })}
          </div>
          <button
            type="button"
            role="menuitem"
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-slate-800 hover:bg-slate-100"
            onClick={() => {
              setOpen(false);
              setAboutOpen(true);
            }}
            data-testid="cloud-about"
          >
            <Info className={ICON} />
            {t('about.link')}
          </button>
          <button
            type="button"
            role="menuitem"
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-slate-800 hover:bg-slate-100"
            onClick={() => {
              setOpen(false);
              onSignOut();
            }}
            data-testid="cloud-sign-out"
          >
            <LogOut className={ICON} />
            {t('cloud.signOut')}
          </button>
        </div>
      )}
      <AboutDialog open={aboutOpen} onOpenChange={setAboutOpen} />
    </div>
  );
}
