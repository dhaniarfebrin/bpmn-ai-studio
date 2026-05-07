import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

interface ResetConfirmModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}

export function ResetConfirmModal({ open, onOpenChange, onConfirm }: ResetConfirmModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-red-600">Reset Diagram</DialogTitle>
          <DialogDescription>
            Are you sure you want to reset the canvas? All unsaved progress will be permanently lost, and the diagram will return to its default empty state.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex gap-2 justify-end sm:justify-end mt-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            className="bg-red-600 hover:bg-red-700 text-white"
            onClick={() => {
              onConfirm();
              onOpenChange(false);
            }}
          >
            Reset Diagram
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
