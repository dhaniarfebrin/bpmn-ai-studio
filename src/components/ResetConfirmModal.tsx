import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';

interface ResetConfirmModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Decisions stored for this diagram; the checkbox to delete them shows only when there are some. */
  decisionCount?: number;
  onConfirm: (alsoDecisions: boolean) => void;
}

export function ResetConfirmModal({ open, onOpenChange, decisionCount = 0, onConfirm }: ResetConfirmModalProps) {
  const t = useT();
  const [alsoDecisions, setAlsoDecisions] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-red-600">{t('dialog.reset.title')}</DialogTitle>
          <DialogDescription>{t('dialog.reset.body')}</DialogDescription>
        </DialogHeader>
        {decisionCount > 0 && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              data-testid="reset-also-decisions"
              checked={alsoDecisions}
              onChange={(e) => setAlsoDecisions(e.target.checked)}
            />
            {t(decisionCount === 1 ? 'dialog.reset.alsoDecisions.one' : 'dialog.reset.alsoDecisions', { n: decisionCount })}
          </label>
        )}
        <DialogFooter className="flex gap-2 justify-end sm:justify-end mt-4">
          <Button variant="outline" onClick={() => {
              setAlsoDecisions(false);
              onOpenChange(false);
            }}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="destructive"
            className="bg-red-600 hover:bg-red-700 text-white"
            onClick={() => {
              onConfirm(decisionCount > 0 && alsoDecisions);
              setAlsoDecisions(false);
              onOpenChange(false);
            }}
          >
            {t('dialog.reset.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
