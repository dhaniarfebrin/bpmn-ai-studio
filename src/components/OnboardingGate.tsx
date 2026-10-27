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

type OnboardingGateProps = {
  open: boolean;
  onAcknowledge: () => void;
};

export function OnboardingGate({ open, onAcknowledge }: OnboardingGateProps) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={() => {}}>
      <DialogContent
        // The gate has no dismiss path: hide the shared dialog's close button and block
        // Escape/outside interaction. Acknowledging is the only way in.
        className="[&>button]:hidden"
        onEscapeKeyDown={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{t('onboarding.title')}</DialogTitle>
          <DialogDescription>{t('onboarding.intro')}</DialogDescription>
        </DialogHeader>

        <ul className="list-disc space-y-2 pl-5 text-sm text-slate-700">
          <li>{t('onboarding.providerData')}</li>
          <li>{t('onboarding.apiKey')}</li>
          <li>{t('onboarding.noRevoke')}</li>
          <li>{t('onboarding.exports')}</li>
        </ul>

        <DialogFooter>
          <Button onClick={onAcknowledge}>{t('onboarding.accept')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
