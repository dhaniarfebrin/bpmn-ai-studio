import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeTabHub, type FakeTabHub } from '../testing/fakeTabs';
import { startTab, type TabRuntime } from './boot';
import { openIdbStore, type IdbStore } from './idbStore';
import { journalKeyOf, writeJournal } from './journal';
import { SYNC_LOCK_NAME } from './tabCoordination';
import { tabLockName } from './tabLocks';

let counter = 0;
const nextName = () => `t-multi-${(counter += 1)}`;
const stores: IdbStore[] = [];
const tabs: TabRuntime[] = [];

async function openTab(name: string, hub: FakeTabHub, tabId?: string, locks: FakeTabHub['locks'] | null = hub.locks) {
  const store = await openIdbStore({ name });
  stores.push(store);
  const onRemoteChange = vi.fn();
  const tab = await startTab(store, {
    tabId,
    locks,
    channel: hub.channel,
    onRemoteChange,
    estimate: () => Promise.resolve(undefined),
  });
  tabs.push(tab);
  return { store, tab, onRemoteChange };
}

afterEach(() => {
  for (const tab of tabs.splice(0)) tab.stop();
  for (const store of stores.splice(0)) store.close();
  localStorage.clear();
});

describe('two tabs', () => {
  it('a commit in A reaches B, and only B is told', async () => {
    const hub = fakeTabHub();
    const name = nextName();
    const a = await openTab(name, hub);
    const b = await openTab(name, hub);
    a.tab.port.set('k', 'v');
    await a.tab.port.flush();
    await vi.waitFor(() => expect(b.tab.port.get('k')).toBe('v'));
    expect(b.onRemoteChange).toHaveBeenCalledWith(['k']);
    expect(a.onRemoteChange).not.toHaveBeenCalled();
  });

  it('a key both tabs wrote with the same value does not tell the other tab', async () => {
    const hub = fakeTabHub();
    const name = nextName();
    const a = await openTab(name, hub);
    const b = await openTab(name, hub);
    a.tab.port.set('same', '0');
    b.tab.port.set('same', '0');
    await a.tab.port.flush();
    await b.tab.port.flush();
    a.tab.port.set('other', '1');
    await a.tab.port.flush();
    await vi.waitFor(() => expect(b.tab.port.get('other')).toBe('1'));
    expect(b.onRemoteChange).not.toHaveBeenCalledWith(expect.arrayContaining(['same']));
    expect(a.onRemoteChange).not.toHaveBeenCalledWith(expect.arrayContaining(['same']));
  });

  it('a removal in A removes the key in B', async () => {
    const hub = fakeTabHub();
    const name = nextName();
    const a = await openTab(name, hub);
    a.tab.port.set('k', 'v');
    await a.tab.port.flush();
    const b = await openTab(name, hub);
    expect(b.tab.port.get('k')).toBe('v');
    a.tab.port.remove('k');
    await a.tab.port.flush();
    await vi.waitFor(() => expect(b.tab.port.get('k')).toBeNull());
  });

  it('an unflushed local value in B survives A\'s commit, then B\'s commit reaches A', async () => {
    const hub = fakeTabHub();
    const name = nextName();
    const a = await openTab(name, hub);
    const b = await openTab(name, hub);
    b.tab.port.set('k', 'mine');
    a.tab.port.set('k', 'theirs');
    await a.tab.port.flush();
    await vi.waitFor(() => expect(b.onRemoteChange).toHaveBeenCalled());
    expect(b.tab.port.get('k')).toBe('mine');
    await b.tab.port.flush();
    await vi.waitFor(() => expect(a.tab.port.get('k')).toBe('mine'));
  });

  it('the sync state written by A is visible to B', async () => {
    const hub = fakeTabHub();
    const name = nextName();
    const a = await openTab(name, hub);
    const b = await openTab(name, hub);
    a.tab.port.set('bpmn-studio.sync.meta.v1', '{"active":"d1"}');
    await a.tab.port.flush();
    await vi.waitFor(() => expect(b.tab.port.get('bpmn-studio.sync.meta.v1')).toBe('{"active":"d1"}'));
  });
});

describe('journals', () => {
  it('a booting tab replays the journal of a dead tab', async () => {
    const hub = fakeTabHub();
    const name = nextName();
    writeJournal([['k', 'v'], ['j', 'w']], journalKeyOf('dead'));
    const a = await openTab(name, hub);
    expect(a.tab.replayed).toBe(2);
    expect(a.tab.port.get('k')).toBe('v');
    expect((await a.store.getAll()).get('k')).toBe('v');
    expect(localStorage.getItem(journalKeyOf('dead'))).toBeNull();
  });

  it('a second booting tab leaves the journal of a live tab alone', async () => {
    const hub = fakeTabHub();
    const name = nextName();
    const a = await openTab(name, hub);
    writeJournal([['k', 'v']], a.tab.journalKey);
    const b = await openTab(name, hub);
    expect(b.tab.replayed).toBe(0);
    expect(localStorage.getItem(a.tab.journalKey)).not.toBeNull();
    expect((await b.store.getAll()).has('k')).toBe(false);
  });

  it('live tabs replay the journal of a tab that dies', async () => {
    const hub = fakeTabHub();
    const name = nextName();
    const a = await openTab(name, hub);
    const b = await openTab(name, hub);
    writeJournal([['k', 'late']], a.tab.journalKey);
    window.dispatchEvent(new StorageEvent('storage', { key: a.tab.journalKey, newValue: 'x' }));
    a.tab.stop();
    await vi.waitFor(() => expect(b.tab.port.get('k')).toBe('late'));
    expect((await b.store.getAll()).get('k')).toBe('late');
    expect(localStorage.getItem(a.tab.journalKey)).toBeNull();
    expect(b.onRemoteChange).toHaveBeenCalledWith(['k']);
  });

  it('a stopped tab hears nothing and frees its lock', async () => {
    const hub = fakeTabHub();
    const name = nextName();
    const a = await openTab(name, hub);
    const b = await openTab(name, hub);
    a.tab.stop();
    b.tab.port.set('k', 'v');
    await b.tab.port.flush();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(a.onRemoteChange).not.toHaveBeenCalled();
    await expect(hub.locks.tryRun(tabLockName(a.tab.tabId), () => Promise.resolve())).resolves.toBe(true);
  });

  it('without locks commits still propagate and a boot replays every other journal', async () => {
    const hub = fakeTabHub();
    const name = nextName();
    writeJournal([['old', '1']], journalKeyOf('other'));
    const a = await openTab(name, hub, undefined, null);
    const b = await openTab(name, hub, undefined, null);
    expect(a.tab.replayed).toBe(1);
    a.tab.port.set('k', 'v');
    await a.tab.port.flush();
    await vi.waitFor(() => expect(b.tab.port.get('k')).toBe('v'));
  });
});

describe('coordination', () => {
  it('MT-new: refresh makes B read what A stored and announces it, with no broadcast', async () => {
    const hub = fakeTabHub();
    const name = nextName();
    const quiet = () => ({ post() {}, close() {} });
    const open = async (id: string) => {
      const store = await openIdbStore({ name });
      stores.push(store);
      const onRemoteChange = vi.fn();
      const tab = await startTab(store, { tabId: id, locks: hub.locks, channel: quiet, onRemoteChange, estimate: () => Promise.resolve(undefined) });
      tabs.push(tab);
      return { tab, onRemoteChange };
    };
    const a = await open('a');
    const b = await open('b');
    a.tab.port.set('bpmn-studio.sync.v1@x', '{"rev":1}');
    await a.tab.port.flush();
    expect(b.tab.port.get('bpmn-studio.sync.v1@x')).toBeNull();
    await b.tab.coordination?.refresh(['bpmn-studio.sync.']);
    expect(b.tab.port.get('bpmn-studio.sync.v1@x')).toBe('{"rev":1}');
    expect(b.onRemoteChange).toHaveBeenCalledWith(['bpmn-studio.sync.v1@x']);
    await expect(b.tab.coordination?.locks.tryRun(SYNC_LOCK_NAME, () => Promise.resolve())).resolves.toBe(true);
  });

  it('coordination is null without locks', async () => {
    const hub = fakeTabHub();
    const a = await openTab(nextName(), hub, undefined, null);
    expect(a.tab.coordination).toBeNull();
  });
});
