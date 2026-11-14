import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { Conflict } from '@/lib/cloud/syncEngine';
import { useT } from '@/i18n';

interface ConflictDialogProps {
  conflict: Conflict | null;
  onResolve: (localId: string, choice: 'server' | 'copy') => void;
  onLater: () => void;
}

/** One diagram changed on two devices. No merge: the user keeps the server's version or keeps theirs as a copy. */
export function ConflictDialog({ conflict, onResolve, onLater }: ConflictDialogProps) {
  const t = useT();
  return (
    <Dialog open={conflict !== null} onOpenChange={(open) => !open && onLater()}>
      <DialogContent className="sm:max-w-md" data-testid="cloud-conflict">
        <DialogHeader>
          <DialogTitle>{t('cloud.conflict.title', { name: conflict?.name ?? '' })}</DialogTitle>
          <DialogDescription>{t('cloud.conflict.body')}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="mt-4 flex gap-2 sm:justify-end">
          <Button variant="outline" onClick={onLater}>
            {t('cloud.conflict.later')}
          </Button>
          <Button variant="outline" onClick={() => conflict && onResolve(conflict.localId, 'copy')} data-testid="cloud-keep-mine">
            {t('cloud.conflict.keepMine')}
          </Button>
          <Button onClick={() => conflict && onResolve(conflict.localId, 'server')} data-testid="cloud-use-server">
            {t('cloud.conflict.useServer')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
