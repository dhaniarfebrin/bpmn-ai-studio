import type { ChannelFactory } from '../storage/broadcast';
import type { TabLocks } from '../storage/tabLocks';

export interface FakeTabHub {
  /** Pass to each tab; every call joins one more endpoint. A post reaches every OTHER endpoint of the same name, in a later microtask, as a structuredClone. */
  channel: ChannelFactory;
  /** One lock table shared by all tabs of the hub. */
  locks: TabLocks;
}

export function fakeTabHub(): FakeTabHub {
  const endpoints = new Map<string, Set<(data: unknown) => void>>();
  const queues = new Map<string, Promise<void>>();
  const busy = new Map<string, number>();
  const run = (name: string, task: () => Promise<void>): Promise<void> => {
    busy.set(name, (busy.get(name) ?? 0) + 1);
    const done = (queues.get(name) ?? Promise.resolve()).then(task).finally(() => busy.set(name, (busy.get(name) ?? 1) - 1));
    queues.set(name, done.catch(() => undefined));
    return done;
  };
  return {
    channel: (name, onMessage) => {
      const peers = endpoints.get(name) ?? new Set();
      endpoints.set(name, peers);
      peers.add(onMessage);
      let open = true;
      return {
        post: (message) => {
          if (!open) throw new Error('channel closed');
          for (const peer of peers) if (peer !== onMessage) queueMicrotask(() => peer(structuredClone(message)));
        },
        close: () => {
          open = false;
          peers.delete(onMessage);
        },
      };
    },
    locks: {
      run,
      tryRun: async (name, task) => {
        if ((busy.get(name) ?? 0) > 0) return false;
        await run(name, task);
        return true;
      },
    },
  };
}
