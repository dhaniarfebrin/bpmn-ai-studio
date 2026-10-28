import { useCallback, useEffect, useRef, useState } from 'react';
import type { ConfirmRequest } from '../components/ConfirmDialog';

export type RequestConfirmation = (request: Omit<ConfirmRequest, 'id'>) => Promise<boolean>;

// One pending confirmation at a time; a new request cancels the previous one.
export function useConfirmation() {
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const confirmResolverRef = useRef<((confirmed: boolean) => void) | null>(null);
  const confirmIdRef = useRef(0);

  const requestConfirmation: RequestConfirmation = useCallback(
    (request: Omit<ConfirmRequest, 'id'>) =>
      new Promise<boolean>((resolve) => {
        confirmResolverRef.current?.(false);
        confirmIdRef.current += 1;
        confirmResolverRef.current = resolve;
        setConfirmRequest({ ...request, id: `confirm-${confirmIdRef.current}` });
      }),
    [],
  );

  const resolveConfirmation = useCallback((confirmed: boolean) => {
    const resolve = confirmResolverRef.current;
    confirmResolverRef.current = null;
    setConfirmRequest(null);
    resolve?.(confirmed);
  }, []);

  useEffect(
    () => () => {
      confirmResolverRef.current?.(false);
      confirmResolverRef.current = null;
    },
    [],
  );

  return { confirmRequest, requestConfirmation, resolveConfirmation };
}
