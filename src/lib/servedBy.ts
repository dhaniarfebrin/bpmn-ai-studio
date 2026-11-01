import { useAppStore } from '@/store/useAppStore';
import { getAdapter } from './providers';
import type { ProviderId } from './providers';

/** `provider model` for the call about to run, so a diagnostic from a feedback report can be sorted by provider. */
export function servedBy(customModel?: string): string {
  const provider = useAppStore.getState().provider as ProviderId;
  try {
    return `${provider} ${customModel || getAdapter(provider).defaultModel}`;
  } catch {
    return `${provider} ${customModel ?? ''}`.trim();
  }
}
