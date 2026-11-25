import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setCurrentLocale } from '../i18n';
import { fakeTabHub, type FakeTabHub } from './testing/fakeTabs';
import { startTab, type TabRuntime } from './storage/boot';
import { openIdbStore, type IdbStore } from './storage/idbStore';
import { setStoragePort } from './storagePort';
import {
  WORKSPACE_STORAGE_KEY,
  createDiagram,
  deleteDiagram,
  listDiagrams,
  renameDiagram,
  resetPageState,
  touchDiagram,
  workspaceEntryKey,
} from './workspace';

let counter = 0;
const nextName = () => `t-ws-${(counter += 1)}`;
const stores: IdbStore[] = [];
const tabs: TabRuntime[] = [];

async function openTab(name: string, hub: FakeTabHub) {
  const store = await openIdbStore({ name });
  stores.push(store);
  const tab = await startTab(store, {
    locks: hub.locks,
    channel: hub.channel,
    onRemoteChange: vi.fn(),
    estimate: () => Promise.resolve(undefined),
  });
  tabs.push(tab);
  return { store, tab };
}
type Tab = Awaited<ReturnType<typeof openTab>>;

async function seed(name: string, puts: [string, string][]) {
  const store = await openIdbStore({ name });
  await store.writeBatch(puts, []);
  store.close();
}
const entry = (id: string, name: string, order: number, updatedAt = 'old'): [string, string] => [
  workspaceEntryKey(id),
  JSON.stringify({ version: 1, id, name, updatedAt, order }),
];
const legacy = (diagrams: { id: string; name: string }[]): [string, string] => [
  WORKSPACE_STORAGE_KEY,
  JSON.stringify({ version: 1, activeId: 'default', diagrams: diagrams.map((d) => ({ ...d, updatedAt: 'old' })) }),
];
const switchTo = (x: Tab) => setStoragePort(x.tab.port);
const listOf = (x: Tab) => {
  switchTo(x);
  return listDiagrams().map((d) => d.name).sort();
};
const stampsOf = (x: Tab) => {
  switchTo(x);
  return Object.fromEntries(listDiagrams().map((d) => [d.id, d.updatedAt]));
};

afterEach(() => {
  for (const tab of tabs.splice(0)) tab.stop();
  for (const store of stores.splice(0)) store.close();
  localStorage.clear();
  setStoragePort(null);
  resetPageState();
  setCurrentLocale('en');
});

describe('workspace index with two tabs', () => {
  it('W1 a diagram created in each tab in one window survives in both', async () => {
    const hub = fakeTabHub();
    const name = nextName();
    const a = await openTab(name, hub);
    const b = await openTab(name, hub);
    switchTo(a);
    createDiagram('A');
    switchTo(b);
    createDiagram('B');
    await a.tab.port.flush();
    await b.tab.port.flush();
    const want = ['A', 'B', 'Untitled diagram'];
    await vi.waitFor(() => expect(listOf(a)).toEqual(want));
    await vi.waitFor(() => expect(listOf(b)).toEqual(want));
  });

  it('W2 touches of two different diagrams in one window both land', async () => {
    const hub = fakeTabHub();
    const name = nextName();
    await seed(name, [entry('default', 'D', 0), entry('x', 'X', 1)]);
    const a = await openTab(name, hub);
    const b = await openTab(name, hub);
    switchTo(a);
    touchDiagram('default');
    switchTo(b);
    touchDiagram('x');
    await a.tab.port.flush();
    await b.tab.port.flush();
    for (const t of [a, b]) {
      await vi.waitFor(() => {
        const stamps = stampsOf(t);
        expect(stamps.default).not.toBe('old');
        expect(stamps.x).not.toBe('old');
      });
    }
  });

  it('W3 a delete in one tab and a rename in the other both land', async () => {
    const hub = fakeTabHub();
    const name = nextName();
    await seed(name, [entry('default', 'D', 0), entry('x', 'X', 1), entry('y', 'Y', 2)]);
    const a = await openTab(name, hub);
    const b = await openTab(name, hub);
    switchTo(a);
    deleteDiagram('x');
    switchTo(b);
    renameDiagram('y', 'Y2');
    await a.tab.port.flush();
    await b.tab.port.flush();
    await vi.waitFor(() => expect(listOf(a)).toEqual(['D', 'Y2']));
    await vi.waitFor(() => expect(listOf(b)).toEqual(['D', 'Y2']));
    expect((await stores[0].getMany([workspaceEntryKey('x')])).size).toBe(0);
  });

  it('W3b an entry another tab created can be deleted and the delete reaches the store', async () => {
    const hub = fakeTabHub();
    const name = nextName();
    await seed(name, [entry('default', 'D', 0)]);
    const a = await openTab(name, hub);
    const b = await openTab(name, hub);
    switchTo(b);
    const z = createDiagram('Z');
    await b.tab.port.flush();
    await vi.waitFor(() => expect(listOf(a)).toContain('Z'));
    switchTo(a);
    deleteDiagram(z.id);
    await a.tab.port.flush();
    await vi.waitFor(() => expect(listOf(a)).toEqual(['D']));
    await vi.waitFor(() => expect(listOf(b)).toEqual(['D']));
    expect((await stores[0].getMany([workspaceEntryKey(z.id)])).size).toBe(0);
  });

  it('W4 a create on a legacy store converts it for the other tab too', async () => {
    const hub = fakeTabHub();
    const name = nextName();
    await seed(name, [legacy([{ id: 'default', name: 'D' }, { id: 'x', name: 'X' }])]);
    const a = await openTab(name, hub);
    const b = await openTab(name, hub);
    switchTo(a);
    createDiagram('C');
    await a.tab.port.flush();
    await vi.waitFor(() => expect(listOf(b)).toEqual(['C', 'D', 'X']));
    expect((await stores[0].getMany([WORKSPACE_STORAGE_KEY])).size).toBe(0);
  });

  it('W5 two legacy-cache tabs: a delete and a touch leave the deleted diagram gone', async () => {
    const hub = fakeTabHub();
    const name = nextName();
    await seed(name, [legacy([{ id: 'default', name: 'Untitled diagram' }, { id: 'x', name: 'x' }, { id: 'y', name: 'y' }])]);
    const a = await openTab(name, hub);
    const b = await openTab(name, hub);
    switchTo(a);
    deleteDiagram('x');
    switchTo(b);
    touchDiagram('default');
    await a.tab.port.flush();
    await b.tab.port.flush();
    await vi.waitFor(() => expect(listOf(a)).toEqual(['Untitled diagram', 'y']));
    await vi.waitFor(() => expect(listOf(b)).toEqual(['Untitled diagram', 'y']));
    const left = await stores[0].getMany([WORKSPACE_STORAGE_KEY, workspaceEntryKey('x')]);
    expect(left.size).toBe(0);
  });

  it('W6 two legacy-cache tabs: a rename and a touch both land', async () => {
    const hub = fakeTabHub();
    const name = nextName();
    await seed(name, [legacy([{ id: 'default', name: 'Untitled diagram' }, { id: 'x', name: 'x' }, { id: 'y', name: 'y' }])]);
    const a = await openTab(name, hub);
    const b = await openTab(name, hub);
    switchTo(a);
    renameDiagram('y', 'Y2');
    switchTo(b);
    touchDiagram('default');
    await a.tab.port.flush();
    await b.tab.port.flush();
    const want = ['Untitled diagram', 'Y2', 'x'];
    await vi.waitFor(() => expect(listOf(a)).toEqual(want));
    await vi.waitFor(() => expect(listOf(b)).toEqual(want));
    expect((await stores[0].getMany([WORKSPACE_STORAGE_KEY])).size).toBe(0);
  });
});
