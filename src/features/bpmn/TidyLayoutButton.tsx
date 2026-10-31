import { useState } from 'react';
import { BrushCleaning } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { useBpmnModeler } from './BpmnModelerContext';
import { t, useT } from '@/i18n';

// View cluster button: lay the current diagram out afresh. Needs a diagram, and waits for the assistant.
export function TidyLayoutButton({ className }: { className?: string }) {
  useT();
  const { tidyLayout } = useBpmnModeler();
  const assistantBusy = useAppStore((state) => state.assistantBusy);
  const hasDiagram = useAppStore((state) => state.richGraph !== null);
  const [running, setRunning] = useState(false);

  const onClick = async () => {
    setRunning(true);
    try {
      await tidyLayout();
    } finally {
      setRunning(false);
    }
  };

  return (
    <button
      onClick={onClick}
      disabled={assistantBusy || running || !hasDiagram}
      className={className}
      title={assistantBusy ? t('canvas.lockedWhileBusy') : t('canvas.tidy')}
      aria-label={t('canvas.tidy')}
    >
      <BrushCleaning className="h-4 w-4" />
    </button>
  );
}
