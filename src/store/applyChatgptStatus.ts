import { getChatgptStatus } from '@/lib/chatgpt/status';
import { useAppStore } from './useAppStore';

/** Brings the store in line with the loaded sign-in state. Moves to ChatGPT only when asked and when the plan is usable. */
export function applyChatgptStatus(switchToChatgpt = false): void {
  const { signedIn, planEnabled, models } = getChatgptStatus();
  const { provider, setAvailableModels, setProvider } = useAppStore.getState();
  const inUse = provider === 'chatgpt';
  if (!inUse && !(switchToChatgpt && signedIn && planEnabled)) return;
  // An empty list can mean OpenAI was unreachable: keep the ChatGPT models already known.
  if (!inUse || models.length > 0) setAvailableModels(models);
  // Also recomputes isConfigured.
  setProvider('chatgpt');
}
