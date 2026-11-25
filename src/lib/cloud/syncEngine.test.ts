import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveRichGraph } from '../richGraphStorage';
import { blackBoxGraph } from '../testing/blackBoxGraph';
import { createDiagram, deleteDiagram, listDiagrams, resetPageState, scopedKey, touchDiagram } from '../workspace';
import { GRAPH_KEY_V2 } from '../storageSchema';
import type { SyncApi, DiagramMeta, ServerDiagram } from './apiClient';
import type { AuthProvider, CloudUser } from './authClient';
import { fakeTabHub } from '../testing/fakeTabs';
import { SYNC_LOCK_NAME, type TabCoordination } from '../storage/tabCoordination';
import { SCOPED_BASE_KEYS } from '../workspace';
import { canReloadPage } from './reloadGuard';
import { createSyncEngine, POLL_MS, PUSH_DEBOUNCE_MS } from './syncEngine';
import { readDiagramSync, readPendingDeletes, writeDiagramSync } from './syncState';

interface Row extends ServerDiagram {
  seq: number;
}

function fakeServer(opts: { repeatTombstones?: boolean } = {}) {
  const rows = new Map<string, Row>();
  let seq = 0;
  const puts: { id: string; rev: number; body: { name: string; doc: Record<string, unknown> }; keepalive: boolean }[] = [];
  const failKeepalive = { on: false };
  const removed: string[] = [];
  const meta = (r: Row): DiagramMeta => ({ client_id: r.client_id, name: r.name, rev: r.rev, schema_version: 1, updated_at: 'x', deleted: r.deleted });
  const api: SyncApi = {
    async list(since) {
      const s = since === undefined ? undefined : Number(since);
      const all = [...rows.values()];
      const out = all.filter((r) => (s === undefined ? !r.deleted : r.seq > s || (opts.repeatTombstones === true && r.deleted)));
      return { diagrams: out.map(meta), cursor: String(Math.max(0, ...out.map((r) => r.seq), s ?? 0)) };
    },
    async get(id) {
      const r = rows.get(id);
      return r && !r.deleted ? { ...meta(r), doc: r.doc } : null;
    },
    async put(id, rev, body, opts) {
      puts.push({ id, rev, body: body as never, keepalive: opts?.keepalive === true });
      if (opts?.keepalive && failKeepalive.on) throw new TypeError('body too large for keepalive');
      const r = rows.get(id);
      if (!r && rev > 0) return { kind: 'missing' };
      if (r && r.rev !== rev) return { kind: 'conflict', diagram: { ...meta(r), doc: r.doc } };
      const next: Row = { client_id: id, name: body.name, rev: rev + 1, schema_version: 1, updated_at: 'x', deleted: false, doc: body.doc, seq: ++seq };
      rows.set(id, next);
      return { kind: 'ok', meta: meta(next) };
    },
    async remove(id) {
      removed.push(id);
      const r = rows.get(id);
      if (r) rows.set(id, { ...r, rev: r.rev + 1, deleted: true, doc: undefined, seq: ++seq });
    },
  };
  /** A write from another device. */
  const other = (id: string, name: string, graph = blackBoxGraph()) => {
    const r = rows.get(id);
    rows.set(id, { client_id: id, name, rev: (r?.rev ?? 0) + 1, schema_version: 1, updated_at: 'x', deleted: false, doc: { name, richGraph: graph }, seq: ++seq });
  };
  const tombstone = (id: string) => {
    const r = rows.get(id)!;
    rows.set(id, { ...r, rev: r.rev + 1, deleted: true, doc: undefined, seq: ++seq });
  };
  return { api, rows, puts, removed, other, tombstone, failKeepalive };
}

function fakeAuth(user: CloudUser | null = { uid: 'u1', email: 'a@b.c' }): AuthProvider & { set(u: CloudUser | null): void } {
  let listener: ((u: CloudUser | null) => void) | null = null;
  return {
    signIn: async () => {},
    signOut: async () => {},
    getToken: async () => 'token',
    onChange(l) {
      listener = l;
      l(user);
      return () => (listener = null);
    },
    set: (u) => listener?.(u),
  };
}

let stop: () => void;
beforeEach(() => {
  localStorage.clear();
  resetPageState();
  vi.useFakeTimers();
});
afterEach(() => {
  stop?.();
  vi.useRealTimers();
});

function boot(server: ReturnType<typeof fakeServer>, auth = fakeAuth(), extra: { canReload?: () => boolean } = {}) {
  const onPageDiagramChanged = vi.fn();
  const engine = createSyncEngine({ api: server.api, auth, onPageDiagramChanged, ...extra });
  stop = engine.start();
  return { engine, onPageDiagramChanged };
}

describe('first login', () => {
  it('uploads local diagrams as new entries without chat, pulls server ones, and overwrites nothing', async () => {
    saveRichGraph(blackBoxGraph());
    localStorage.setItem('bpmn-studio.chat.v1', JSON.stringify([{ role: 'user', display: 'hi', payload: 'hi' }]));
    const before = localStorage.getItem(scopedKey(GRAPH_KEY_V2));
    const server = fakeServer();
    server.other('remote-1', 'From phone');
    const { engine } = boot(server);
    await engine.sync();

    expect(server.puts).toHaveLength(1);
    expect(server.puts[0].rev).toBe(0);
    expect(Object.keys(server.puts[0].body.doc).sort()).toEqual(['dmn', 'forms', 'name', 'reqdoc', 'richGraph'].filter((k) => k in server.puts[0].body.doc));
    expect(server.puts[0].body.doc).not.toHaveProperty('chat');
    expect(server.puts[0].id).not.toBe('default'); // the default id is the same on every device
    expect(localStorage.getItem(scopedKey(GRAPH_KEY_V2))).toBe(before);
    const names = listDiagrams().map((d) => d.name);
    expect(names).toContain('From phone');
    expect(listDiagrams()).toHaveLength(2);
    expect(engine.getStatus().phase).toBe('idle');
    const pulled = listDiagrams().find((d) => d.name === 'From phone')!;
    expect(readDiagramSync(pulled.id)).toEqual({ cloudId: 'remote-1', rev: 1, dirty: false });
  });

  it('drops a pulled document that fails the import checks', async () => {
    const server = fakeServer();
    server.other('bad', 'Bad', { nodes: 'nope' } as never);
    const { engine } = boot(server);
    const errors: (string | null)[] = [];
    engine.subscribe(() => errors.push(engine.getStatus().error));
    await engine.sync();
    expect(listDiagrams().map((d) => d.name)).not.toContain('Bad');
    expect(errors).toContain('invalid');
  });
});

describe('push', () => {
  it('waits for a quiet 3 s after the last edit, then pushes once', async () => {
    saveRichGraph(blackBoxGraph());
    const server = fakeServer();
    const { engine } = boot(server);
    await engine.sync();
    server.puts.length = 0;

    saveRichGraph(blackBoxGraph());
    await vi.advanceTimersByTimeAsync(PUSH_DEBOUNCE_MS - 1);
    saveRichGraph(blackBoxGraph()); // restarts the wait
    await vi.advanceTimersByTimeAsync(PUSH_DEBOUNCE_MS - 1);
    expect(server.puts).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(server.puts).toHaveLength(1);
    expect(server.puts[0].rev).toBe(1);
    expect(readDiagramSync('default')?.dirty).toBe(false);
  });

  it('sends a delete for a synced diagram removed here', async () => {
    const server = fakeServer();
    server.other('remote-1', 'From phone');
    const { engine } = boot(server);
    await engine.sync();
    const pulled = listDiagrams().find((d) => d.name === 'From phone')!;
    const { deleteDiagram } = await import('../workspace');
    deleteDiagram(pulled.id);
    expect(readPendingDeletes()).toEqual(['remote-1']);
    await engine.sync();
    expect(server.removed).toEqual(['remote-1']);
    expect(readPendingDeletes()).toEqual([]);
  });
});

describe('conflict (409)', () => {
  async function conflicted() {
    saveRichGraph(blackBoxGraph());
    const server = fakeServer();
    const booted = boot(server);
    await booted.engine.sync();
    const cloudId = readDiagramSync('default')!.cloudId;
    server.other(cloudId, 'Server name'); // another device saved first
    saveRichGraph(blackBoxGraph());
    await booted.engine.sync();
    await booted.engine.sync(); // the follow-up pass that uploads the copy
    return { server, cloudId, ...booted };
  }

  it('keeps both versions automatically: mine becomes a copy uploaded as new, no dialog', async () => {
    const { engine, cloudId, server } = await conflicted();
    expect(engine.getStatus().conflicts).toEqual([]);
    const list = listDiagrams();
    expect(list).toHaveLength(2);
    expect(list.find((d) => d.id === 'default')!.name).toMatch(/copy/);
    const serverCopy = list.find((d) => d.id !== 'default')!;
    expect(serverCopy.name).toBe('Server name');
    expect(readDiagramSync(serverCopy.id)?.cloudId).toBe(cloudId);
    const mine = readDiagramSync('default')!;
    expect(mine.cloudId).not.toBe(cloudId);
    expect(server.rows.get(mine.cloudId)?.rev).toBe(1);
    expect(engine.getStatus().copied).toEqual({ localId: 'default', name: expect.stringMatching(/copy/) });
  });

  it('makes the copy exactly once, however often it syncs or polls afterwards', async () => {
    const { engine, server } = await conflicted();
    const putsBefore = server.puts.length;
    await engine.sync();
    await vi.advanceTimersByTimeAsync(POLL_MS * 3);
    await engine.sync();
    expect(listDiagrams()).toHaveLength(2);
    expect(server.puts).toHaveLength(putsBefore);
    expect(listDiagrams().filter((d) => /copy/.test(d.name))).toHaveLength(1);
  });

  it('a manual "use server version" still works as a fallback', async () => {
    saveRichGraph(blackBoxGraph());
    const server = fakeServer();
    const { engine } = boot(server);
    await engine.sync();
    const cloudId = readDiagramSync('default')!.cloudId;
    server.other(cloudId, 'Server name');
    engine.resolveConflict('default', 'server'); // no conflict recorded: a no-op
    expect(listDiagrams()).toHaveLength(1);
  });

  it('same content on the server is not a conflict: the rev is adopted', async () => {
    saveRichGraph(blackBoxGraph());
    const server = fakeServer();
    const { engine } = boot(server);
    await engine.sync();
    const cloudId = readDiagramSync('default')!.cloudId;
    // The server saved our next push but the client never saw the reply: same doc, higher rev, key order differs.
    const row = server.rows.get(cloudId)!;
    const doc = row.doc as Record<string, unknown>;
    server.rows.set(cloudId, { ...row, rev: row.rev + 1, doc: Object.fromEntries(Object.entries(doc).reverse()) });
    saveRichGraph(blackBoxGraph());
    await vi.advanceTimersByTimeAsync(0);
    await engine.sync();
    expect(engine.getStatus().conflicts).toEqual([]);
    expect(listDiagrams()).toHaveLength(1);
    expect(readDiagramSync('default')).toMatchObject({ cloudId, rev: 2, dirty: false });
  });
});

describe('leaving the page', () => {
  it('flushes a waiting edit with keepalive on pagehide', async () => {
    saveRichGraph(blackBoxGraph());
    const server = fakeServer();
    const { engine } = boot(server);
    await engine.sync();
    server.puts.length = 0;
    saveRichGraph(blackBoxGraph());
    window.dispatchEvent(new Event('pagehide'));
    await vi.advanceTimersByTimeAsync(0);
    expect(server.puts).toHaveLength(1);
    expect(server.puts[0].keepalive).toBe(true);
    expect(readDiagramSync('default')?.dirty).toBe(false);
    expect(engine.getStatus().pending).toBe(false);
  });

  it('a keepalive that throws (body too large) never throws out and leaves the dirty flag', async () => {
    saveRichGraph(blackBoxGraph());
    const server = fakeServer();
    const { engine } = boot(server);
    await engine.sync();
    server.failKeepalive.on = true;
    saveRichGraph(blackBoxGraph());
    expect(() => window.dispatchEvent(new Event('pagehide'))).not.toThrow();
    await vi.advanceTimersByTimeAsync(0);
    expect(readDiagramSync('default')?.dirty).toBe(true);
    // The next normal sync still pushes it.
    server.failKeepalive.on = false;
    await engine.sync();
    expect(readDiagramSync('default')?.dirty).toBe(false);
  });

  it('does nothing when nothing is waiting', async () => {
    saveRichGraph(blackBoxGraph());
    const server = fakeServer();
    const { engine } = boot(server);
    await engine.sync();
    server.puts.length = 0;
    window.dispatchEvent(new Event('pagehide'));
    await vi.advanceTimersByTimeAsync(0);
    expect(server.puts).toHaveLength(0);
  });
});

describe('fresher pull', () => {
  it('pulls when the tab becomes visible again and on the poll interval', async () => {
    saveRichGraph(blackBoxGraph());
    const server = fakeServer();
    const { engine } = boot(server);
    await engine.sync();
    server.other('remote-1', 'From phone');
    document.dispatchEvent(new Event('visibilitychange')); // visible in jsdom
    await vi.advanceTimersByTimeAsync(0);
    expect(listDiagrams().map((d) => d.name)).toContain('From phone');
    server.other('remote-2', 'From tablet');
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(listDiagrams().map((d) => d.name)).toContain('From tablet');
    expect(engine.getStatus().phase).toBe('idle');
  });
});

describe('reload from a pull', () => {
  async function remoteChange(canReload: () => boolean) {
    saveRichGraph(blackBoxGraph());
    const server = fakeServer();
    const booted = boot(server, fakeAuth(), { canReload });
    await booted.engine.sync();
    server.other(readDiagramSync('default')!.cloudId, 'Remote name');
    return { server, ...booted };
  }

  it('is deferred while the guard says input is at risk, with a banner flag, then happens', async () => {
    let safe = false;
    const { engine, onPageDiagramChanged } = await remoteChange(() => safe);
    await engine.sync();
    expect(onPageDiagramChanged).not.toHaveBeenCalled();
    expect(engine.getStatus().remoteUpdate).toBe(true);
    safe = true;
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(onPageDiagramChanged).toHaveBeenCalledTimes(1);
  });

  it('typed chat text is not lost when a remote change arrives', async () => {
    const area = document.createElement('textarea');
    document.body.appendChild(area);
    area.focus();
    area.value = 'draw a loan approval process';
    const { engine, onPageDiagramChanged } = await remoteChange(() => canReloadPage(false));
    await engine.sync();
    await vi.advanceTimersByTimeAsync(POLL_MS * 3);
    expect(onPageDiagramChanged).not.toHaveBeenCalled(); // no reload, so the draft survives
    expect(area.value).toBe('draw a loan approval process');
    expect(engine.getStatus().remoteUpdate).toBe(true);
    engine.reloadNow(); // the user's choice from the banner
    expect(onPageDiagramChanged).toHaveBeenCalledTimes(1);
    expect(engine.getStatus().remoteUpdate).toBe(false);
    area.remove();
  });
});

describe('tombstones', () => {
  it('applies a remote delete once and ignores a repeated or unknown tombstone', async () => {
    const server = fakeServer({ repeatTombstones: true });
    server.other('remote-1', 'From phone');
    const { engine } = boot(server);
    await engine.sync();
    expect(listDiagrams()).toHaveLength(2);

    server.tombstone('remote-1');
    await engine.sync();
    expect(listDiagrams().map((d) => d.name)).not.toContain('From phone');
    const count = listDiagrams().length;

    await engine.sync(); // the server repeats the tombstone
    await engine.sync();
    expect(listDiagrams()).toHaveLength(count);

    server.other('never-seen', 'x');
    server.tombstone('never-seen');
    await engine.sync();
    expect(listDiagrams()).toHaveLength(count);
    expect(engine.getStatus().phase).toBe('idle');
  });

  it('keeps a diagram edited here after a remote delete, as a new upload', async () => {
    const server = fakeServer();
    server.other('remote-1', 'From phone');
    const { engine } = boot(server);
    await engine.sync();
    const pulled = listDiagrams().find((d) => d.name === 'From phone')!;
    server.tombstone('remote-1');
    const { touchDiagram } = await import('../workspace');
    touchDiagram(pulled.id);
    await engine.sync();
    expect(listDiagrams().some((d) => d.id === pulled.id)).toBe(true);
    expect(readDiagramSync(pulled.id)?.cloudId).not.toBe('remote-1');
  });
});

describe('signed out', () => {
  it('does not call the server until a user signs in, and still remembers edits', async () => {
    const server = fakeServer();
    const auth = fakeAuth(null);
    const { engine } = boot(server, auth);
    saveRichGraph(blackBoxGraph());
    await vi.advanceTimersByTimeAsync(PUSH_DEBOUNCE_MS * 2);
    expect(server.puts).toHaveLength(0);
    expect(readDiagramSync('default')?.dirty).toBe(true);
    auth.set({ uid: 'u1', email: null });
    await engine.sync();
    expect(server.puts).toHaveLength(1);
  });
});

describe('across tabs', () => {
  const stops: Array<() => void> = [];
  afterEach(() => {
    for (const off of stops.splice(0)) off();
  });

  function twoEngines(server: ReturnType<typeof fakeServer>, calls: string[], flush: () => Promise<boolean> = async () => true) {
    const hub = fakeTabHub();
    let active = 0;
    let maxActive = 0;
    const track = <A extends unknown[], R>(name: string, fn: (...a: A) => Promise<R>) =>
      async (...a: A): Promise<R> => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        calls.push(name);
        try {
          await Promise.resolve();
          return await fn(...a);
        } finally {
          active -= 1;
        }
      };
    const api: SyncApi = { ...server.api, list: track('list', server.api.list), put: track('put', server.api.put) };
    const make = () => {
      const coordination: TabCoordination = {
        locks: hub.locks,
        refresh: async (prefixes, keys) => {
          calls.push(keys && keys.length > 0 ? 'refresh-content' : 'refresh');
          void prefixes;
        },
        flush: async () => {
          calls.push('flush');
          return flush();
        },
      };
      const onPageDiagramChanged = vi.fn();
      const engine = createSyncEngine({ api, auth: fakeAuth(), onPageDiagramChanged, coordination });
      stops.push(engine.start());
      return { engine, onPageDiagramChanged, coordination };
    };
    return { a: make(), b: make(), hub, maxActive: () => maxActive };
  }

  it('SL1: two engines syncing at once never overlap, and each pass is refresh, pass, flush', async () => {
    saveRichGraph(blackBoxGraph());
    const server = fakeServer();
    const calls: string[] = [];
    const { a, b, maxActive } = twoEngines(server, calls);
    await Promise.all([a.engine.sync(), b.engine.sync()]);
    expect(maxActive()).toBe(1);
    const passes = calls.filter((c) => c === 'refresh' || c === 'flush');
    expect(passes.slice(0, 2)).toEqual(['refresh', 'flush']);
    expect(calls.indexOf('list')).toBeGreaterThan(calls.indexOf('refresh'));
    expect(calls.indexOf('flush')).toBeGreaterThan(calls.indexOf('list'));
  });

  it('SL2: one never-synced diagram synced by both engines is uploaded once with rev 0', async () => {
    saveRichGraph(blackBoxGraph());
    const server = fakeServer();
    const { a, b } = twoEngines(server, []);
    await Promise.all([a.engine.sync(), b.engine.sync()]);
    expect(server.puts.filter((p) => p.rev === 0)).toHaveLength(1);
  });

  it('SL6: a dirty diagram refreshes its content keys before the put', async () => {
    saveRichGraph(blackBoxGraph());
    const server = fakeServer();
    const calls: string[] = [];
    const { a } = twoEngines(server, calls);
    await a.engine.sync();
    expect(calls.indexOf('refresh-content')).toBeGreaterThan(-1);
    expect(calls.indexOf('refresh-content')).toBeLessThan(calls.indexOf('put'));
    const spy = vi.spyOn(a.coordination, 'refresh');
    saveRichGraph(blackBoxGraph({ name: 'again' } as never));
    await a.engine.sync();
    const withKeys = spy.mock.calls.find(([, keys]) => keys && keys.length > 0);
    expect(withKeys?.[0]).toEqual([]);
    expect(withKeys?.[1]).toEqual(SCOPED_BASE_KEYS.map((base) => scopedKey(base, 'default')));
  });

  it('SL3: a pull that replaces the page diagram reloads only after the flush resolves', async () => {
    saveRichGraph(blackBoxGraph());
    const server = fakeServer();
    let release: (ok: boolean) => void = () => undefined;
    let hold = false;
    const { a } = twoEngines(server, [], () => (hold ? new Promise<boolean>((r) => (release = r)) : Promise.resolve(true)));
    await a.engine.sync();
    const cloudId = readDiagramSync('default')!.cloudId;
    server.other(cloudId, 'Changed elsewhere');
    hold = true;
    const done = a.engine.sync();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(a.onPageDiagramChanged).not.toHaveBeenCalled();
    release(true);
    await done;
    expect(a.onPageDiagramChanged).toHaveBeenCalledTimes(1);
  });

  it('SL4: flushOnLeave while the other engine holds the lock sends nothing and keeps the dirty flag', async () => {
    saveRichGraph(blackBoxGraph());
    const server = fakeServer();
    const { a, hub } = twoEngines(server, []);
    await a.engine.sync();
    server.puts.length = 0;
    saveRichGraph(blackBoxGraph());
    let release: () => void = () => undefined;
    const held = hub.locks.run(SYNC_LOCK_NAME, () => new Promise<void>((r) => (release = r)));
    window.dispatchEvent(new Event('pagehide'));
    await vi.advanceTimersByTimeAsync(0);
    expect(server.puts).toHaveLength(0);
    expect(readDiagramSync('default')?.dirty).toBe(true);
    release();
    await held;
  });

  describe('writers outside a pass', () => {
    function oneEngine(server: ReturnType<typeof fakeServer>, hooks: { onRefresh?: () => void; flush?: () => Promise<boolean> } = {}) {
      const hub = fakeTabHub();
      const calls: string[] = [];
      const coordination: TabCoordination = {
        locks: hub.locks,
        refresh: async () => {
          calls.push('refresh');
          hooks.onRefresh?.();
        },
        flush: async () => {
          calls.push('flush');
          return hooks.flush ? hooks.flush() : true;
        },
      };
      const onPageDiagramChanged = vi.fn(() => calls.push('reload'));
      const engine = createSyncEngine({ api: server.api, auth: fakeAuth(), onPageDiagramChanged, coordination });
      stops.push(engine.start());
      return { engine, calls, onPageDiagramChanged };
    }

    it('SW1: a touch outside the lock writes the dirty flag inside the job, with the refreshed rev', async () => {
      saveRichGraph(blackBoxGraph());
      const server = fakeServer();
      let override = false;
      const { engine } = oneEngine(server, {
        onRefresh: () => {
          if (override) writeDiagramSync('default', { cloudId: readDiagramSync('default')!.cloudId, rev: 7, dirty: false });
        },
      });
      await engine.sync();
      expect(readDiagramSync('default')?.dirty).toBe(false);
      override = true;
      touchDiagram('default');
      expect(readDiagramSync('default')?.dirty).toBe(false);
      await vi.advanceTimersByTimeAsync(0);
      expect(readDiagramSync('default')).toMatchObject({ rev: 7, dirty: true });
    });

    it('SW2: touch then delete before the job writes no record for the diagram', async () => {
      saveRichGraph(blackBoxGraph());
      const { engine } = oneEngine(fakeServer());
      await engine.sync();
      const entry = createDiagram('second');
      touchDiagram(entry.id);
      deleteDiagram(entry.id);
      await vi.advanceTimersByTimeAsync(0);
      expect(readDiagramSync(entry.id)).toBeNull();
    });

    it('SW3: a delete outside the lock queues its cloud id after the job', async () => {
      saveRichGraph(blackBoxGraph());
      const { engine } = oneEngine(fakeServer());
      const entry = createDiagram('second');
      const cloudId = 'cloud-second';
      writeDiagramSync(entry.id, { cloudId, rev: 1, dirty: false });
      await engine.sync();
      deleteDiagram(entry.id);
      expect(readPendingDeletes()).not.toContain(cloudId);
      await vi.advanceTimersByTimeAsync(0);
      expect(readPendingDeletes()).toContain(cloudId);
    });

    it('SW4: a manual resolveConflict runs under the lock and reloads after the flush; auto does not deadlock', async () => {
      saveRichGraph(blackBoxGraph());
      const server = fakeServer();
      let release: (ok: boolean) => void = () => undefined;
      let hold = false;
      const { engine, calls, onPageDiagramChanged } = oneEngine(server, {
        flush: () => (hold ? new Promise<boolean>((r) => (release = r)) : Promise.resolve(true)),
      });
      await engine.sync();
      const cloudId = readDiagramSync('default')!.cloudId;
      server.other(cloudId, 'Elsewhere', {} as never);
      touchDiagram('default');
      await engine.sync();
      // The automatic copy could not apply the unusable server document, so the conflict stays for the dialog.
      expect(engine.getStatus().conflicts).toHaveLength(1);
      Object.assign(server.rows.get(cloudId)!.doc as object, { richGraph: blackBoxGraph() });
      onPageDiagramChanged.mockClear();
      calls.length = 0;
      hold = true;
      engine.resolveConflict('default', 'server');
      expect(engine.getStatus().conflicts).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(0);
      expect(engine.getStatus().conflicts).toHaveLength(0);
      expect(calls.slice(0, 2)).toEqual(['refresh', 'flush']);
      expect(onPageDiagramChanged).not.toHaveBeenCalled();
      release(true);
      hold = false;
      await vi.advanceTimersByTimeAsync(0);
      expect(onPageDiagramChanged).toHaveBeenCalledTimes(1);
      expect(calls.indexOf('reload')).toBeGreaterThan(calls.indexOf('flush'));
    });
  });
});
