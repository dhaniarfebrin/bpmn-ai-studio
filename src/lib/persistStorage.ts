import { recordDiagnostic } from './diagnostics';

/** Asks the browser to keep this site's storage through eviction. Best effort; never throws. */
export async function requestPersistentStorage(): Promise<void> {
  try {
    const granted = await navigator.storage?.persist?.();
    const result = granted === undefined ? 'unsupported' : granted ? 'granted' : 'denied';
    recordDiagnostic('info', `Persistent storage ${result}`);
  } catch {
    // Some browsers reject the request; the app works the same without it.
  }
}
