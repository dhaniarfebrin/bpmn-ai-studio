import { t } from '../../i18n';
import {
  applyRemoteDiagram,
  buildSyncPayload,
  deleteDiagram,
  getPageDiagramId,
  isSyncPayloadEmpty,
  isTabStale,
  listDiagrams,
  onDiagramEvent,
  renameDiagram,
  scopedKey,
  SCOPED_BASE_KEYS,
  type DiagramEvent,
} from '../workspace';
import { SYNC_LOCK_NAME, type TabCoordination } from '../storage/tabCoordination';
import { ApiError, type SyncApi, type ServerDiagram } from './apiClient';
import type { AuthProvider, CloudUser } from './authClient';
import {
  clearAllSyncState,
  clearDiagramSync,
  readDiagramSync,
  readPendingDeletes,
  readSyncMeta,
  SYNC_REFRESH_PREFIXES,
  writeDiagramSync,
  writePendingDeletes,
  writeSyncMeta,
} from './syncState';

export type SyncPhase = 'signedOut' | 'idle' | 'syncing' | 'error';
export type SyncErrorCode = 'auth' | 'network' | 'limit' | 'tooLarge' | 'invalid' | 'storage';

export interface Conflict {
  localId: string;
  name: string;
  server: ServerDiagram;
}

export interface SyncStatus {
  phase: SyncPhase;
  error: SyncErrorCode | null;
  conflicts: Conflict[];
  lastSyncedAt: number | null;
  user: CloudUser | null;
  /** An edit waits for its push (the quiet timer is set). */
  pending: boolean;
  /** The server cannot be reached and diagrams are kept only on this device. */
  offline: boolean;
  /** A pull replaced the open diagram, but reloading now could lose input: the user chooses when. */
  remoteUpdate: boolean;
  /** A conflict was resolved by keeping this device's version as a copy. */
  copied: { localId: string; name: string } | null;
}

export interface SyncEngineDeps {
  api: SyncApi;
  auth: AuthProvider;
  /** Quiet time after the last edit before a push. */
  debounceMs?: number;
  /** The diagram this page shows was replaced or deleted by a pull: the page must reload to show it. */
  onPageDiagramChanged?: () => void;
  /** False while a reload could lose the user's input (chat running, unsent text, an edited field). Default: true. */
  canReload?: () => boolean;
  /** Interval of the pull while the tab is visible. */
  pollMs?: number;
  /** Lock and cache refresh of the IndexedDB tab. Absent or null: passes run unlocked, as before. */
  coordination?: TabCoordination | null;
}

export interface SyncEngine {
  start(): () => void;
  /** Runs one pull + push now (also what a focus does). Resolves when it is finished. */
  sync(): Promise<void>;
  resolveConflict(localId: string, choice: 'server' | 'copy'): void;
  /** Reloads the page now onto a diagram a pull replaced (the user's choice from the banner). */
  reloadNow(): void;
  dismissCopied(): void;
  getStatus(): SyncStatus;
  subscribe(listener: () => void): () => void;
}

export const PUSH_DEBOUNCE_MS = 3000;
export const POLL_MS = 30000;
const SAFE_ID = /^[A-Za-z0-9._-]{1,128}$/;

class SyncFailure extends Error {
  readonly code: SyncErrorCode;
  constructor(code: SyncErrorCode) {
    super(code);
    this.code = code;
  }
}

function classify(error: unknown): SyncErrorCode {
  if (error instanceof SyncFailure) return error.code;
  if (error instanceof ApiError && error.status === 401) return 'auth';
  return 'network';
}

/** JSON with sorted keys, so two documents with the same content compare equal. */
function stable(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}

function newCloudId(): string {
  return crypto.randomUUID();
}

export function createSyncEngine(deps: SyncEngineDeps): SyncEngine {
  const { api, auth } = deps;
  const debounceMs = deps.debounceMs ?? PUSH_DEBOUNCE_MS;
  let status: SyncStatus = { phase: 'signedOut', error: null, conflicts: [], lastSyncedAt: null, user: null, pending: false, offline: false, remoteUpdate: false, copied: null };
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<void> | null = null;
  let again = false;
  // Counts the edits of each local diagram, so a push can tell whether the diagram changed while it was in flight.
  const edits = new Map<string, number>();
  const pollMs = deps.pollMs ?? POLL_MS;
  let pushing = false;
  let reloadWanted = false;
  let inLock = false;
  // Writes made outside a pass wait here and are applied by a short locked job, after a refresh from the store.
  const queuedDirty = new Set<string>();
  const queuedDeletes = new Set<string>();
  let persistQueued = false;

  function setStatus(patch: Partial<SyncStatus>): void {
    status = { ...status, ...patch };
    for (const listener of listeners) listener();
  }

  function schedulePush(): void {
    if (!status.user) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void sync();
    }, debounceMs);
    if (!status.pending) setStatus({ pending: true });
  }

  function hasDirty(): boolean {
    return listDiagrams().some((d) => readDiagramSync(d.id)?.dirty);
  }

  /** Reloads only when it cannot lose input or interrupt a push; otherwise the banner lets the user decide. */
  function tryReload(): void {
    if (inLock) return;
    if (!reloadWanted || !deps.onPageDiagramChanged) return;
    if (pushing || deps.canReload?.() === false) {
      if (!status.remoteUpdate) setStatus({ remoteUpdate: true });
      return;
    }
    reloadWanted = false;
    deps.onPageDiagramChanged();
  }

  function markDirty(localId: string): void {
    const s = readDiagramSync(localId);
    if (!s) writeDiagramSync(localId, { cloudId: newCloudId(), rev: 0, dirty: true });
    else if (!s.dirty) writeDiagramSync(localId, { ...s, dirty: true });
  }

  function onEvent(event: DiagramEvent): void {
    if (event.kind === 'touch') {
      if (isTabStale()) return;
      edits.set(event.id, (edits.get(event.id) ?? 0) + 1);
      if (deps.coordination && !inLock) {
        queuedDirty.add(event.id);
        queuePersist();
      } else markDirty(event.id);
      schedulePush();
      return;
    }
    // Announced before the diagram's keys are removed, so its sync state can still be read.
    const s = readDiagramSync(event.id);
    if (deps.coordination && !inLock) {
      // Any rev counts: a never-pushed id costs one DELETE, which the api treats as done on 404.
      if (s) queuedDeletes.add(s.cloudId);
      queuedDirty.delete(event.id);
      queuePersist();
    } else if (s && s.rev > 0) writePendingDeletes([...new Set([...readPendingDeletes(), s.cloudId])]);
    if (status.conflicts.some((c) => c.localId === event.id)) {
      setStatus({ conflicts: status.conflicts.filter((c) => c.localId !== event.id) });
    }
    schedulePush();
  }

  /** Writes the queued dirty flags and deletes. Runs inside the lock, right after the refresh. */
  function applyQueued(): void {
    if (queuedDirty.size > 0) {
      const ids = new Set(listDiagrams().map((d) => d.id));
      for (const id of queuedDirty) if (ids.has(id)) markDirty(id);
      queuedDirty.clear();
    }
    if (queuedDeletes.size > 0) {
      writePendingDeletes([...new Set([...readPendingDeletes(), ...queuedDeletes])]);
      queuedDeletes.clear();
    }
  }

  function queuePersist(): void {
    const c = deps.coordination;
    if (!c || persistQueued) return;
    persistQueued = true;
    void locked(c, () => {
      persistQueued = false;
    }).then(tryReload);
  }

  function ensureAccount(user: CloudUser): void {
    const meta = readSyncMeta();
    // Another account: nothing known about the old one applies. Local diagrams are then uploaded as new entries.
    if (meta && meta.account !== user.uid) clearAllSyncState();
    if (!meta || meta.account !== user.uid) writeSyncMeta({ account: user.uid, cursor: null });
  }

  async function flushDeletes(): Promise<void> {
    for (const cloudId of readPendingDeletes()) {
      await api.remove(cloudId);
      writePendingDeletes(readPendingDeletes().filter((id) => id !== cloudId));
    }
  }

  function pageChanged(localId: string): void {
    if (localId !== getPageDiagramId()) return;
    reloadWanted = true;
    tryReload();
  }

  function applyOrFail(doc: unknown, replaceId?: string) {
    try {
      return applyRemoteDiagram(doc, replaceId);
    } catch {
      throw new SyncFailure('storage');
    }
  }

  /** Returns the first non-fatal problem (an unusable server document), which does not stop the pass. */
  async function pull(user: CloudUser): Promise<SyncErrorCode | null> {
    let problem: SyncErrorCode | null = null;
    const { diagrams, cursor } = await api.list(readSyncMeta()?.cursor ?? undefined);
    for (const m of diagrams) {
      if (!SAFE_ID.test(m.client_id)) continue;
      const localId = listDiagrams().find((d) => readDiagramSync(d.id)?.cloudId === m.client_id)?.id;
      const state = localId ? readDiagramSync(localId) : null;
      if (m.deleted) {
        // A tombstone can come again, and can name a diagram this device never had: both are no-ops.
        if (!localId || !state) continue;
        if (state.dirty) {
          // Edited here after it was deleted elsewhere: keep it, as a new upload.
          writeDiagramSync(localId, { cloudId: newCloudId(), rev: 0, dirty: true });
          continue;
        }
        clearDiagramSync(localId);
        try {
          deleteDiagram(localId);
          pageChanged(localId);
        } catch {
          // The last diagram cannot be deleted; it stays and is uploaded again as new.
        }
        continue;
      }
      if (localId && state && (state.dirty || m.rev <= state.rev)) continue;
      const full = await api.get(m.client_id);
      if (!full || full.deleted) continue;
      const entry = applyOrFail(full.doc, localId);
      if (!entry) {
        problem ??= 'invalid';
        continue;
      }
      writeDiagramSync(entry.id, { cloudId: m.client_id, rev: full.rev, dirty: false });
      if (localId) pageChanged(localId);
    }
    writeSyncMeta({ account: user.uid, cursor });
    return problem;
  }

  async function pushOne(localId: string, retried = false, keepalive = false): Promise<SyncErrorCode | null> {
    const s = readDiagramSync(localId);
    if (!s) return null;
    let payload;
    try {
      payload = buildSyncPayload(localId);
    } catch {
      return 'invalid';
    }
    if (!payload) return null;
    if (s.rev === 0 && isSyncPayloadEmpty(payload)) {
      clearDiagramSync(localId);
      return null;
    }
    const stamp = edits.get(localId) ?? 0;
    let res;
    pushing = true;
    try {
      res = await api.put(s.cloudId, s.rev, { name: payload.name, doc: payload }, keepalive ? { keepalive: true } : undefined);
    } finally {
      pushing = false;
    }
    switch (res.kind) {
      case 'ok': {
        const changed = (edits.get(localId) ?? 0) !== stamp;
        writeDiagramSync(localId, { cloudId: s.cloudId, rev: res.meta.rev, dirty: changed });
        if (changed) schedulePush();
        return null;
      }
      case 'conflict': {
        if (res.diagram.deleted && !retried) {
          // Deleted elsewhere, edited here: bring it back with the server's rev.
          writeDiagramSync(localId, { cloudId: s.cloudId, rev: res.diagram.rev, dirty: true });
          return pushOne(localId, true, keepalive);
        }
        if (!res.diagram.deleted && stable(res.diagram.doc) === stable(payload)) {
          // The server already holds exactly this content (a lost response): adopt its rev, nothing to merge.
          const changed = (edits.get(localId) ?? 0) !== stamp;
          writeDiagramSync(localId, { cloudId: s.cloudId, rev: res.diagram.rev, dirty: changed });
          if (changed) schedulePush();
          return null;
        }
        setStatus({ conflicts: [...status.conflicts.filter((c) => c.localId !== localId), { localId, name: payload.name, server: res.diagram }] });
        // Once per conflict: the copy gives this diagram a new cloud id, so it cannot conflict again. A failure leaves
        // the conflict in place for the dialog, and a conflicted diagram is not pushed again.
        resolveConflict(localId, 'copy', true);
        return null;
      }
      case 'missing':
        if (retried) return 'network';
        writeDiagramSync(localId, { cloudId: s.cloudId, rev: 0, dirty: true });
        return pushOne(localId, true, keepalive);
      case 'limit':
        return 'limit';
      case 'tooLarge':
        return 'tooLarge';
    }
  }

  async function push(keepalive = false): Promise<SyncErrorCode | null> {
    let problem: SyncErrorCode | null = null;
    // A diagram that has never been synced is uploaded as a new entry (this is also the first login).
    for (const d of listDiagrams()) if (!readDiagramSync(d.id)) markDirty(d.id);
    const ids = listDiagrams()
      .filter((d) => readDiagramSync(d.id)?.dirty && !status.conflicts.some((c) => c.localId === d.id))
      .map((d) => d.id);
    // The prefix refresh does not cover content keys: re-read them so the payload is not built from a stale cache.
    if (deps.coordination && ids.length > 0) {
      await deps.coordination.refresh([], ids.flatMap((id) => SCOPED_BASE_KEYS.map((base) => scopedKey(base, id))));
    }
    for (const d of listDiagrams()) {
      const s = readDiagramSync(d.id);
      if (!s?.dirty || status.conflicts.some((c) => c.localId === d.id)) continue;
      problem ??= await pushOne(d.id, false, keepalive);
    }
    return problem;
  }

  async function pass(): Promise<void> {
    const user = status.user;
    if (!user || isTabStale()) return;
    setStatus({ phase: 'syncing', error: null });
    try {
      ensureAccount(user);
      await flushDeletes();
      const pulled = await pull(user);
      const pushed = await push();
      const error = pulled ?? pushed;
      setStatus(error ? { phase: 'error', error, offline: false } : { phase: 'idle', error: null, offline: false, lastSyncedAt: Date.now() });
    } catch (e) {
      const error = classify(e);
      setStatus({ phase: 'error', error, offline: error === 'network' && hasDirty() });
    }
  }

  function locked(c: TabCoordination, task: () => Promise<void> | void): Promise<void> {
    return c.locks
      .run(SYNC_LOCK_NAME, async () => {
        inLock = true;
        try {
          await c.refresh(SYNC_REFRESH_PREFIXES);
          applyQueued();
          await task();
          await c.flush();
        } finally {
          inLock = false;
        }
      })
      .catch(() => setStatus({ phase: 'error', error: 'storage' }));
  }

  const runPass = (): Promise<void> => (deps.coordination ? locked(deps.coordination, pass) : pass());

  function sync(): Promise<void> {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (status.pending) setStatus({ pending: false });
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await runPass();
        tryReload();
      } while (again);
    })().finally(() => {
      running = null;
    });
    return running;
  }

  function resolveConflict(localId: string, choice: 'server' | 'copy', auto = false): void {
    const c = deps.coordination;
    // The auto path already runs inside a locked pass: taking the lock again would deadlock.
    if (auto || !c) return resolveNow(localId, choice, auto);
    void locked(c, () => resolveNow(localId, choice, false)).then(tryReload);
  }

  function resolveNow(localId: string, choice: 'server' | 'copy', auto: boolean): void {
    const conflict = status.conflicts.find((c) => c.localId === localId);
    const s = readDiagramSync(localId);
    if (!conflict || !s) return;
    try {
      if (choice === 'server') {
        if (!applyOrFail(conflict.server.doc, localId)) return setStatus({ phase: 'error', error: 'invalid' });
        writeDiagramSync(localId, { cloudId: s.cloudId, rev: conflict.server.rev, dirty: false });
      } else {
        // The server's version becomes a new local diagram; this one stays as a copy and is uploaded as new.
        const entry = applyOrFail(conflict.server.doc);
        if (!entry) return setStatus({ phase: 'error', error: 'invalid' });
        writeDiagramSync(entry.id, { cloudId: s.cloudId, rev: conflict.server.rev, dirty: false });
        writeDiagramSync(localId, { cloudId: newCloudId(), rev: 0, dirty: true });
        const copyName = `${conflict.name} ${t('cloud.copySuffix')}`;
        renameDiagram(localId, copyName);
        if (auto) setStatus({ copied: { localId, name: copyName } });
      }
    } catch (e) {
      return setStatus({ phase: 'error', error: classify(e) });
    }
    setStatus({ conflicts: status.conflicts.filter((c) => c.localId !== localId) });
    // The automatic copy leaves this diagram's content as it is, so no reload (it would also drop the notice).
    if (!auto) pageChanged(localId);
    void sync();
  }

  /** Best effort when the page is hidden or closing: sends what is waiting with keepalive. A failure never throws;
   * the persisted dirty flag makes the next start push it. */
  function flushOnLeave(): void {
    try {
      if (!status.user || isTabStale() || running) return;
      if (timer === null && !hasDirty()) return;
      if (timer) clearTimeout(timer);
      timer = null;
      if (status.pending) setStatus({ pending: false });
      const c = deps.coordination;
      const send = c
        ? c.locks.tryRun(SYNC_LOCK_NAME, async () => {
            inLock = true;
            try {
              await push(true);
            } finally {
              inLock = false;
            }
          })
        : push(true);
      const flush: Promise<void> = send
        .then(
          () => {},
          () => {},
        )
        .finally(() => {
          if (running === flush) running = null;
        });
      running = flush;
    } catch {
      // Nothing to do: the dirty flag is the safety net.
    }
  }

  function start(): () => void {
    const offEvents = onDiagramEvent(onEvent);
    const offAuth = auth.onChange((user) => {
      if (user) {
        setStatus({ user, phase: 'idle', error: null });
        void sync();
      } else {
        if (timer) clearTimeout(timer);
        timer = null;
        setStatus({ user: null, phase: 'signedOut', error: null, conflicts: [], pending: false, offline: false, remoteUpdate: false, copied: null });
      }
    });
    const onFocus = () => {
      if (status.user) void sync();
    };
    window.addEventListener('focus', onFocus);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushOnLeave();
      else if (status.user) void sync();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flushOnLeave);
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible' && status.user && !running) void sync();
      else tryReload();
    }, pollMs);
    return () => {
      clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flushOnLeave);
      offEvents();
      offAuth();
      window.removeEventListener('focus', onFocus);
      if (timer) clearTimeout(timer);
      timer = null;
    };
  }

  return {
    start,
    sync,
    resolveConflict,
    reloadNow() {
      reloadWanted = false;
      setStatus({ remoteUpdate: false });
      deps.onPageDiagramChanged?.();
    },
    dismissCopied: () => setStatus({ copied: null }),
    getStatus: () => status,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
