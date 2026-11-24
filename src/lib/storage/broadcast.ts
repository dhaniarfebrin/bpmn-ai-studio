import { recordDiagnostic } from '../diagnostics';

export const STORAGE_CHANNEL = 'bpmn-studio-storage';

export interface StorageMessage {
  v: 1;
  from: string;
  keys: string[];
}
export interface ChannelLike {
  post(message: StorageMessage): void;
  close(): void;
}
/** Null when the browser has no BroadcastChannel. */
export type ChannelFactory = (name: string, onMessage: (data: unknown) => void) => ChannelLike | null;

export const browserChannel: ChannelFactory = (name, onMessage) => {
  if (typeof BroadcastChannel === 'undefined') return null;
  const channel = new BroadcastChannel(name);
  channel.onmessage = (event: MessageEvent<unknown>) => onMessage(event.data);
  return { post: (message) => channel.postMessage(message), close: () => channel.close() };
};

export interface StorageBroadcast {
  announce(keys: readonly string[]): void;
  close(): void;
}

function remoteKeys(data: unknown, tabId: string): string[] | null {
  if (typeof data !== 'object' || data === null) return null;
  const { v, from, keys } = data as Record<string, unknown>;
  if (v !== 1 || typeof from !== 'string' || from === tabId) return null;
  if (!Array.isArray(keys) || keys.length === 0 || !keys.every((key) => typeof key === 'string')) return null;
  return keys as string[];
}

/** Tells the other tabs which keys this tab stored (names only, never values) and hands their announcements to `onRemote`. */
export function openStorageBroadcast(
  tabId: string,
  onRemote: (keys: string[]) => void,
  factory: ChannelFactory = browserChannel,
): StorageBroadcast {
  const channel = factory(STORAGE_CHANNEL, (data) => {
    const keys = remoteKeys(data, tabId);
    if (keys) onRemote(keys);
  });
  if (channel === null) {
    recordDiagnostic('info', 'BroadcastChannel unavailable; other tabs are not told about changes');
    return { announce: () => undefined, close: () => undefined };
  }
  let closed = false;
  return {
    announce: (keys) => {
      if (closed || keys.length === 0) return;
      try {
        channel.post({ v: 1, from: tabId, keys: [...keys] });
      } catch (error) {
        recordDiagnostic('warn', 'Storage change was not announced', String(error));
      }
    },
    close: () => {
      if (closed) return;
      closed = true;
      channel.close();
    },
  };
}
