import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { createRng, type Rng } from '../testing/randomGraph';
import { memoryKvStore } from '../testing/memoryKvStore';
import { hydrateCachedPort } from './boot';
import { openIdbStore, type IdbStore } from './idbStore';
import { resetStorageHealth } from './storageHealth';
import type { CachedPort } from './cachedPort';

const KEYS = ['a', 'b', 'bpmn-studio.x.v1@d1', 'bpmn-studio.x.v2@d1', 'é😀'];
const PIECES = ['a', 'b', 'é', '😀', ' ', '{'];
const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
const OPERATIONS = 60;
const noEstimate = () => Promise.resolve(undefined);

function randomValue(rng: Rng): string {
  let value = '';
  for (let i = rng.int(41); i > 0; i -= 1) value += rng.pick(PIECES);
  return rng.chance(0.1) ? '' : value;
}

function expectSame(port: CachedPort, model: Map<string, string>): void {
  for (const key of KEYS) expect(port.get(key)).toBe(model.get(key) ?? null);
  expect(port.keys().sort()).toEqual([...model.keys()].sort());
  let size = 0;
  for (const [key, value] of model) size += key.length + value.length;
  expect(port.estimateSize()).toBe(size);
}

beforeEach(() => {
  localStorage.clear();
  resetStorageHealth();
});

describe('cachedPort: the cache never diverges from what a fresh hydrate reads', () => {
  it.each(SEEDS)('fake-indexeddb, seed %i', async (seed) => {
    const rng = createRng(seed);
    const name = `p-${seed}`;
    const model = new Map<string, string>();
    let store: IdbStore = await openIdbStore({ name });
    let port = (await hydrateCachedPort(store, { estimate: noEstimate })).port;
    for (let step = 0; step < OPERATIONS; step += 1) {
      const roll = rng.next();
      if (roll < 0.5) {
        const key = rng.pick(KEYS);
        const value = randomValue(rng);
        port.set(key, value);
        model.set(key, value);
      } else if (roll < 0.7) {
        const key = rng.pick(KEYS);
        port.remove(key);
        model.delete(key);
      } else if (roll < 0.85) {
        await port.flush();
      } else {
        await port.flush();
        port.dispose();
        store.close();
        store = await openIdbStore({ name });
        port = (await hydrateCachedPort(store, { estimate: noEstimate })).port;
        expect(await store.getAll()).toEqual(model);
      }
      expectSame(port, model);
    }
    port.dispose();
    store.close();
  });

  it.each(SEEDS)('memoryKvStore with failed flushes and crashes, seed %i', async (seed) => {
    const rng = createRng(seed);
    const model = new Map<string, string>();
    let store = memoryKvStore();
    let port = (await hydrateCachedPort(store, { estimate: noEstimate })).port;
    for (let step = 0; step < OPERATIONS; step += 1) {
      const roll = rng.next();
      if (roll < 0.4) {
        const key = rng.pick(KEYS);
        const value = randomValue(rng);
        port.set(key, value);
        model.set(key, value);
      } else if (roll < 0.55) {
        const key = rng.pick(KEYS);
        port.remove(key);
        model.delete(key);
      } else if (roll < 0.7) {
        await port.flush();
      } else if (roll < 0.8) {
        store.failNext(new Error('x'));
        await port.flush();
      } else if (roll < 0.9) {
        await port.flush();
        port.dispose();
        port = (await hydrateCachedPort(store, { estimate: noEstimate })).port;
      } else {
        // crash on leave: the held flush never finishes; only the journal survives
        store.hold();
        port.persistNow();
        port.dispose();
        store = memoryKvStore(store.data); // the old store keeps its held write forever
        port = (await hydrateCachedPort(store, { estimate: noEstimate })).port;
      }
      expectSame(port, model);
    }
    port.dispose();
  });
});
