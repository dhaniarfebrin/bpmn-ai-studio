import { useState } from 'react';
import { BrushCleaning } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { useBpmnModeler } from './BpmnModelerContext';
import { t, useT } from '@/i18n';

// Canvas toolbar: lay the current diagram out afresh. Needs a diagram, and waits for the assistant.
export function TidyLayoutButton() {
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
      className="p-2.5 hover:bg-slate-100 rounded-md transition-colors flex items-center justify-center text-slate-600 hover:text-slate-900 border-t border-slate-200 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
      title={assistantBusy ? t('canvas.lockedWhileBusy') : t('canvas.tidy')}
      aria-label={t('canvas.tidy')}
    >
      <BrushCleaning className="w-5 h-5" />
    </button>
  );
}
