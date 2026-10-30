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

interface ExportLossyModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // The one-line summary of what could not be kept (see lib/engineLossy).
  summary: string;
  onConfirm: () => void;
}

// Asked once before a BPMN export of an engine diagram that lost settings the user has not dismissed.
export function ExportLossyModal({ open, onOpenChange, summary, onConfirm }: ExportLossyModalProps) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('dialog.exportLossy.title')}</DialogTitle>
          <DialogDescription>{t('dialog.exportLossy.body', { summary })}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex gap-2 justify-end sm:justify-end mt-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            onClick={() => {
              onConfirm();
              onOpenChange(false);
            }}
          >
            {t('dialog.exportLossy.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
