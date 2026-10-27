import { useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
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

export interface ConfirmRequest {
  id: string;
  title: string;
  description: string;
  details?: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

interface ConfirmDialogProps {
  request: ConfirmRequest | null;
  onResolve: (confirmed: boolean) => void;
}

export function ConfirmDialog({ request, onResolve }: ConfirmDialogProps) {
    const t = useT();
  const cancelRef = useRef<HTMLButtonElement>(null);

  if (!request) return null;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onResolve(false);
      }}
    >
      <DialogContent
        className="sm:max-w-lg"
        onOpenAutoFocus={(event) => {
          // Destructive/structural confirmations should default to the safe
          // action, not the primary button.
          event.preventDefault();
          cancelRef.current?.focus();
        }}
      >
        <DialogHeader>
          <div className="flex items-start gap-3 text-left">
            <span className="mt-0.5 rounded-full bg-amber-100 p-1.5 text-amber-700">
              <AlertTriangle className="h-4 w-4" />
            </span>
            <div>
              <DialogTitle>{request?.title ?? ''}</DialogTitle>
              <DialogDescription className="mt-1 text-slate-600">
                {request?.description ?? ''}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {request?.details && request.details.length > 0 && (
          <div className="max-h-48 overflow-auto rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
            <ul className="space-y-1 text-xs text-slate-700">
              {request.details.map((detail, index) => (
                <li key={index} className="break-words">
                  {detail}
                </li>
              ))}
            </ul>
          </div>
        )}

        <DialogFooter className="mt-1 gap-2 sm:space-x-0">
          <Button
            ref={cancelRef}
            type="button"
            variant="outline"
            onClick={() => onResolve(false)}
          >
            {request?.cancelLabel ?? t('common.cancel')}
          </Button>
          <Button
            type="button"
            variant={request?.destructive ? 'destructive' : 'default'}
            onClick={() => onResolve(true)}
          >
            {request?.confirmLabel ?? t('common.continue')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
