import { useState } from 'react';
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
      {/* The wand with sparkles of the mockup (i-tidy) */}
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="m4 20 11-11" />
        <path d="m14 4 .8 1.8 1.8.8-1.8.8L14 9.2l-.8-1.8-1.8-.8 1.8-.8zM19 9l.6 1.3 1.4.7-1.4.6L19 13l-.6-1.4L17 11l1.4-.7z" />
      </svg>
    </button>
  );
}
