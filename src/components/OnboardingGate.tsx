import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type OnboardingGateProps = {
  open: boolean;
  onAcknowledge: () => void;
};

export function OnboardingGate({ open, onAcknowledge }: OnboardingGateProps) {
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
          <DialogTitle>Before you start</DialogTitle>
          <DialogDescription>
            This app runs entirely in your browser. There is no server behind it, and nothing is
            sent to the authors of this app.
          </DialogDescription>
        </DialogHeader>

        <ul className="list-disc space-y-2 pl-5 text-sm text-slate-700">
          <li>
            Prompts and diagram content are sent to the AI provider you select (OpenAI, Anthropic,
            Google, or a router you configure yourself).
          </li>
          <li>
            Your API key is stored in this browser&apos;s localStorage and is sent only to that
            provider.
          </li>
          <li>
            Because there is no backend, this app cannot revoke or delete your key. Use a key with a
            limited spend limit.
          </li>
          <li>Exports stay local: exported files are created on your device and never uploaded.</li>
        </ul>

        <DialogFooter>
          <Button onClick={onAcknowledge}>I understand</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
