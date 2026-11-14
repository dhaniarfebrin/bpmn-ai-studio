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
  type DiagramEvent,
} from '../workspace';
import { ApiError, type ApiClient, type ServerDiagram } from './apiClient';
import type { AuthProvider, CloudUser } from './authClient';
import {
  clearAllSyncState,
  clearDiagramSync,
  readDiagramSync,
  readPendingDeletes,
  readSyncMeta,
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
}

export interface SyncEngineDeps {
  api: ApiClient;
  auth: AuthProvider;
  /** Quiet time after the last edit before a push. */
  debounceMs?: number;
  /** The diagram this page shows was replaced or deleted by a pull: the page must reload to show it. */
  onPageDiagramChanged?: () => void;
}

export interface SyncEngine {
  start(): () => void;
  /** Runs one pull + push now (also what a focus does). Resolves when it is finished. */
  sync(): Promise<void>;
  resolveConflict(localId: string, choice: 'server' | 'copy'): void;
  getStatus(): SyncStatus;
  subscribe(listener: () => void): () => void;
}

export const PUSH_DEBOUNCE_MS = 3000;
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

function newCloudId(): string {
  return crypto.randomUUID();
}

export function createSyncEngine(deps: SyncEngineDeps): SyncEngine {
  const { api, auth } = deps;
  const debounceMs = deps.debounceMs ?? PUSH_DEBOUNCE_MS;
  let status: SyncStatus = { phase: 'signedOut', error: null, conflicts: [], lastSyncedAt: null, user: null };
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<void> | null = null;
  let again = false;
  // Counts the edits of each local diagram, so a push can tell whether the diagram changed while it was in flight.
  const edits = new Map<string, number>();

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
      markDirty(event.id);
      schedulePush();
      return;
    }
    // Announced before the diagram's keys are removed, so its sync state can still be read.
    const s = readDiagramSync(event.id);
    if (s && s.rev > 0) writePendingDeletes([...new Set([...readPendingDeletes(), s.cloudId])]);
    if (status.conflicts.some((c) => c.localId === event.id)) {
      setStatus({ conflicts: status.conflicts.filter((c) => c.localId !== event.id) });
    }
    schedulePush();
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
    if (localId === getPageDiagramId()) deps.onPageDiagramChanged?.();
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

  async function pushOne(localId: string, retried = false): Promise<SyncErrorCode | null> {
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
    const res = await api.put(s.cloudId, s.rev, { name: payload.name, doc: payload });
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
          return pushOne(localId, true);
        }
        setStatus({ conflicts: [...status.conflicts.filter((c) => c.localId !== localId), { localId, name: payload.name, server: res.diagram }] });
        return null;
      }
      case 'missing':
        if (retried) return 'network';
        writeDiagramSync(localId, { cloudId: s.cloudId, rev: 0, dirty: true });
        return pushOne(localId, true);
      case 'limit':
        return 'limit';
      case 'tooLarge':
        return 'tooLarge';
    }
  }

  async function push(): Promise<SyncErrorCode | null> {
    let problem: SyncErrorCode | null = null;
    // A diagram that has never been synced is uploaded as a new entry (this is also the first login).
    for (const d of listDiagrams()) if (!readDiagramSync(d.id)) markDirty(d.id);
    for (const d of listDiagrams()) {
      const s = readDiagramSync(d.id);
      if (!s?.dirty || status.conflicts.some((c) => c.localId === d.id)) continue;
      problem ??= await pushOne(d.id);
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
      setStatus(error ? { phase: 'error', error } : { phase: 'idle', error: null, lastSyncedAt: Date.now() });
    } catch (e) {
      setStatus({ phase: 'error', error: classify(e) });
    }
  }

  function sync(): Promise<void> {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await pass();
      } while (again);
    })().finally(() => {
      running = null;
    });
    return running;
  }

  function resolveConflict(localId: string, choice: 'server' | 'copy'): void {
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
        renameDiagram(localId, `${conflict.name} ${t('cloud.copySuffix')}`);
      }
    } catch (e) {
      return setStatus({ phase: 'error', error: classify(e) });
    }
    setStatus({ conflicts: status.conflicts.filter((c) => c.localId !== localId) });
    pageChanged(localId);
    void sync();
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
        setStatus({ user: null, phase: 'signedOut', error: null, conflicts: [] });
      }
    });
    const onFocus = () => {
      if (status.user) void sync();
    };
    window.addEventListener('focus', onFocus);
    return () => {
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
    getStatus: () => status,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
