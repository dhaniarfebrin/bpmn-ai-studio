import { useCallback, useEffect, useRef, useState } from 'react';

const STEP_MS = 100;

// The answer while it is written. Never stored: the final message replaces it. A timer, not an animation frame,
// which would freeze in a covered window.
export function useAnswerDraft() {
  const [draft, setDraft] = useState('');
  const latestRef = useRef('');
  const timerRef = useRef<number | undefined>(undefined);

  const cancelTimer = useCallback(() => {
    window.clearTimeout(timerRef.current);
    timerRef.current = undefined;
  }, []);

  const onAnswerText = useCallback((text: string) => {
    latestRef.current = text;
    timerRef.current ??= window.setTimeout(() => {
      timerRef.current = undefined;
      setDraft(latestRef.current);
    }, STEP_MS);
  }, []);

  const clearDraft = useCallback(() => {
    cancelTimer();
    setDraft('');
  }, [cancelTimer]);

  useEffect(() => cancelTimer, [cancelTimer]);

  return { draft, onAnswerText, clearDraft };
}
