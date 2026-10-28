import { useCallback, useRef, useState } from 'react';
import { t } from '@/i18n';

// Elapsed-seconds label for a running request, with the streamed element
// count. A held status (the repair pass) replaces the label until released.
export function useElapsedProgress() {
  const [progress, setProgress] = useState<string | null>(null);
  const elementCountRef = useRef(0);
  const progressOverrideRef = useRef<string | null>(null);

  const onProgress = useCallback(({ elements }: { elements: number }) => {
    elementCountRef.current = elements;
  }, []);

  const holdStatus = useCallback((text: string) => {
    elementCountRef.current = 0;
    progressOverrideRef.current = text;
    setProgress(progressOverrideRef.current);
  }, []);

  const releaseStatus = useCallback(() => {
    progressOverrideRef.current = null;
  }, []);

  // Returns the stop function for the request's finally block.
  const start = useCallback(() => {
    setProgress('0s');
    elementCountRef.current = 0;
    progressOverrideRef.current = null;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      if (progressOverrideRef.current) return;
      const seconds = `${Math.floor((Date.now() - startedAt) / 1000)}s`;
      const count = elementCountRef.current;
      setProgress(count > 0 ? t('chat.progressElements', { time: seconds, n: count }) : seconds);
    }, 1000);
    return () => {
      window.clearInterval(timer);
      setProgress(null);
    };
  }, []);

  return { progress, start, onProgress, holdStatus, releaseStatus };
}
