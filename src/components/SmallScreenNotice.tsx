import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useT } from '@/i18n';

export const SMALL_SCREEN_DISMISSED_KEY = 'bpmn-studio.smallScreenDismissed';
const SMALL_SCREEN_MAX_WIDTH = 767;

function dismissed(): boolean {
  try {
    return sessionStorage.getItem(SMALL_SCREEN_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

/** Shown once per session when the app opens on a phone-sized screen. */
export function SmallScreenNotice() {
  const t = useT();
  const [open, setOpen] = useState(() => window.innerWidth <= SMALL_SCREEN_MAX_WIDTH && !dismissed());

  const close = () => {
    try {
      sessionStorage.setItem(SMALL_SCREEN_DISMISSED_KEY, '1');
    } catch {
      // Without session storage the notice simply shows again on the next load.
    }
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('smallScreen.title')}</DialogTitle>
          <DialogDescription>{t('smallScreen.body')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button onClick={close}>{t('smallScreen.continue')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
