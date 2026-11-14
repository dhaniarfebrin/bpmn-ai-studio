import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveRichGraph } from '../richGraphStorage';
import { blackBoxGraph } from '../testing/blackBoxGraph';
import { listDiagrams, resetPageState, scopedKey } from '../workspace';
import { GRAPH_KEY_V2 } from '../storageSchema';
import type { ApiClient, DiagramMeta, ServerDiagram } from './apiClient';
import type { AuthProvider, CloudUser } from './authClient';
import { createSyncEngine, PUSH_DEBOUNCE_MS } from './syncEngine';
import { readDiagramSync, readPendingDeletes } from './syncState';

interface Row extends ServerDiagram {
  seq: number;
}

function fakeServer(opts: { repeatTombstones?: boolean } = {}) {
  const rows = new Map<string, Row>();
  let seq = 0;
  const puts: { id: string; rev: number; body: { name: string; doc: Record<string, unknown> } }[] = [];
  const removed: string[] = [];
  const meta = (r: Row): DiagramMeta => ({ client_id: r.client_id, name: r.name, rev: r.rev, schema_version: 1, updated_at: 'x', deleted: r.deleted });
  const api: ApiClient = {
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
    async put(id, rev, body) {
      puts.push({ id, rev, body: body as never });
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
  return { api, rows, puts, removed, other, tombstone };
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

function boot(server: ReturnType<typeof fakeServer>, auth = fakeAuth()) {
  const onPageDiagramChanged = vi.fn();
  const engine = createSyncEngine({ api: server.api, auth, onPageDiagramChanged });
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
    return { server, cloudId, ...booted };
  }

  it('stops at the conflict and does not merge', async () => {
    const { engine, server } = await conflicted();
    const status = engine.getStatus();
    expect(status.conflicts).toHaveLength(1);
    expect(status.conflicts[0].server.name).toBe('Server name');
    const putsBefore = server.puts.length;
    await engine.sync();
    expect(server.puts).toHaveLength(putsBefore); // a conflicted diagram is not pushed again
  });

  it('use server version: replaces the local diagram and reloads the page', async () => {
    const { engine, onPageDiagramChanged, cloudId, server } = await conflicted();
    engine.resolveConflict('default', 'server');
    await engine.sync();
    expect(engine.getStatus().conflicts).toEqual([]);
    expect(listDiagrams().find((d) => d.id === 'default')!.name).toBe('Server name');
    expect(readDiagramSync('default')).toEqual({ cloudId, rev: server.rows.get(cloudId)!.rev, dirty: false });
    expect(onPageDiagramChanged).toHaveBeenCalled();
  });

  it('keep mine as a copy: both versions exist and mine is uploaded as a new entry', async () => {
    const { engine, cloudId, server } = await conflicted();
    engine.resolveConflict('default', 'copy');
    await engine.sync();
    const list = listDiagrams();
    expect(list).toHaveLength(2);
    expect(list.find((d) => d.id === 'default')!.name).toMatch(/copy/);
    const serverCopy = list.find((d) => d.id !== 'default')!;
    expect(serverCopy.name).toBe('Server name');
    expect(readDiagramSync(serverCopy.id)?.cloudId).toBe(cloudId);
    const mine = readDiagramSync('default')!;
    expect(mine.cloudId).not.toBe(cloudId);
    expect(server.rows.get(mine.cloudId)?.rev).toBe(1);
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
