import { t } from '../../i18n';
import { recordDiagnostic } from '../diagnostics';
import { APP_INFO } from '../appInfo';
import {
  DEFAULT_DIAGRAM_ID,
  WORKSPACE_ACTIVE_KEY,
  WORKSPACE_ENTRY_PREFIX,
  WORKSPACE_STORAGE_KEY,
  workspaceEntryKey,
} from '../workspace';
import type { CachedPort } from './cachedPort';
import type { IdbStore, KvEntry } from './idbStore';
import { localStorageReader, readMigratedHint, writeMigratedHint } from './journal';
import { getMigrationReport, resetMigrationReport, updateMigrationReport } from './migrationReport';
import { browserTabLocks, type TabLocks } from './tabLocks';

export const MIGRATE_LOCK_NAME = 'bpmn-studio-migrate'; // proposal
export const MIGRATION_MARKER_KEY = 'bpmn-studio.idbMigration.v1'; // IDB only; not a MOVE family

// Literal on purpose: workspace.ts and storageSchema.ts pull zod and the store. The guard test K1 compares this list with the constants.
export const MOVE_FAMILIES: readonly string[] = [
  'bpmn-studio.richGraph',
  'bpmn-studio.chat',
  'bpmn-studio.graphSnapshots',
  'bpmn-studio.canvasDraft',
  'bpmn-studio.arranged',
  'bpmn-studio.forms',
  'bpmn-studio.formSnapshots',
  'bpmn-studio.dmn',
  'bpmn-studio.dmnSnapshots',
  'bpmn-studio.reqdoc',
  'bpmn-studio.sync',
  'bpmn-studio.workspace',
  'bpmn-studio.sync.meta',
  'bpmn-studio.sync.deletes',
];
/** Families whose content decides a merge; the others (canvasDraft, arranged, sync) follow the winner. */
export const CONTENT_FAMILIES: readonly string[] = [
  'bpmn-studio.richGraph',
  'bpmn-studio.chat',
  'bpmn-studio.graphSnapshots',
  'bpmn-studio.forms',
  'bpmn-studio.formSnapshots',
  'bpmn-studio.dmn',
  'bpmn-studio.dmnSnapshots',
  'bpmn-studio.reqdoc',
];

export { getMigrationReport, resetMigrationReport };
export type { MigrationReport } from './migrationReport';

export type Fingerprint = string;
export interface MigrationMarker {
  version: 1;
  from: 'localStorage';
  at: string;
  appVersion: string;
  count: number;
  chars: number;
  lsActiveId: string | null;
  manifest: Record<string, Fingerprint>;
}
export type MigrateResult =
  | { kind: 'copied'; count: number; chars: number }
  | { kind: 'already' }
  | { kind: 'adopted-existing' }
  | { kind: 'restored'; count: number }
  | { kind: 'fallback'; reason: 'quota' | 'write-failed' | 'readback' };

type LocalReader = Pick<Storage, 'length' | 'key' | 'getItem'>;
export interface MigrateDeps {
  ls?: LocalReader;
  /** undefined: browserTabLocks(). null: no locks (putIfAbsent alone guards). */
  locks?: TabLocks | null;
  now?: () => string;
  /** Ids of the copies reconcile makes. */
  newId?: () => string;
}

const FAMILY = /^(.*)\.v(\d+)(@.*)?$/;
const MOVE_SET = new Set(MOVE_FAMILIES);

export function isMoveKey(key: string): boolean {
  const match = FAMILY.exec(key);
  return match !== null && MOVE_SET.has(match[1]);
}

/** FNV-1a over UTF-16 code units, with the length: a change detector, not a hash for security. */
export function fingerprint(value: string): Fingerprint {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${value.length}:${hash.toString(16)}`;
}

/** Every MOVE key of the store with its value; null when the store cannot be read. */
export function readLocalMoveKeys(ls: LocalReader): Map<string, string> | null {
  try {
    const found = new Map<string, string>();
    for (let i = 0; i < ls.length; i += 1) {
      const key = ls.key(i);
      if (key === null || !isMoveKey(key)) continue;
      const value = ls.getItem(key);
      if (value !== null) found.set(key, value);
    }
    return found;
  } catch {
    return null;
  }
}

function activeIdOf(ls: Map<string, string>): string | null {
  try {
    const parsed: unknown = JSON.parse(ls.get(WORKSPACE_STORAGE_KEY) ?? 'null');
    const id =
      typeof parsed === 'object' && parsed !== null
        ? (parsed as { activeId?: unknown }).activeId
        : undefined;
    return typeof id === 'string' ? id : null;
  } catch {
    return null;
  }
}

function buildMarker(ls: Map<string, string>, at: string): MigrationMarker {
  const manifest: Record<string, Fingerprint> = {};
  let chars = 0;
  for (const [key, value] of ls) {
    manifest[key] = fingerprint(value);
    chars += key.length + value.length;
  }
  return {
    version: 1,
    from: 'localStorage',
    at,
    appVersion: APP_INFO.version,
    count: ls.size,
    chars,
    lsActiveId: activeIdOf(ls),
    manifest,
  };
}

/** Copies every MOVE key once, verified. The localStorage copy is never written. Never rejects except on a lock failure. */
export async function migrateFromLocalStorage(
  store: IdbStore,
  deps: MigrateDeps = {}
): Promise<MigrateResult> {
  const locks = deps.locks === undefined ? browserTabLocks() : deps.locks;
  const now = deps.now ?? (() => new Date().toISOString());
  let result: MigrateResult = { kind: 'already' };
  const body = async (): Promise<void> => {
    const started = performance.now();
    const found = await store.getMany([MIGRATION_MARKER_KEY]);
    const existing = found.get(MIGRATION_MARKER_KEY);
    if (existing !== undefined) {
      if (!readMigratedHint()) {
        let at = now();
        try {
          const parsed = (JSON.parse(existing) as { at?: unknown }).at;
          if (typeof parsed === 'string') at = parsed;
        } catch {
          // an unreadable marker still proves a copy was made
        }
        writeMigratedHint(at);
      }
      result = { kind: 'already' };
      return;
    }
    let ls = readLocalMoveKeys(deps.ls ?? localStorageReader());
    if (ls === null) {
      recordDiagnostic('warn', 'Storage migration: localStorage unreadable');
      ls = new Map();
    }
    const idbMove = [...(await store.getAll())].filter(([key]) => isMoveKey(key));
    if (idbMove.length > 0) {
      // A flag-ON profile from before the migration existed: its IndexedDB data is the truth.
      const at = now();
      if (
        await store.putIfAbsent(
          MIGRATION_MARKER_KEY,
          [[MIGRATION_MARKER_KEY, JSON.stringify(buildMarker(ls, at))]],
          { durability: 'strict' }
        )
      ) {
        writeMigratedHint(at);
      }
      recordDiagnostic('info', 'Storage migration skipped: IndexedDB already holds data');
      result = { kind: 'adopted-existing' };
      return;
    }
    const restored = readMigratedHint(); // hint but no marker: IndexedDB was evicted or deleted
    const at = now();
    const marker = buildMarker(ls, at);
    const puts: KvEntry[] = [...ls, [MIGRATION_MARKER_KEY, JSON.stringify(marker)]];
    let written: boolean;
    try {
      written = await store.putIfAbsent(MIGRATION_MARKER_KEY, puts, { durability: 'strict' });
    } catch (error) {
      const name =
        error instanceof Error ||
        (typeof DOMException !== 'undefined' && error instanceof DOMException)
          ? error.name
          : 'Error';
      recordDiagnostic('error', 'Storage migration failed; using localStorage', name);
      result = {
        kind: 'fallback',
        reason: name === 'QuotaExceededError' ? 'quota' : 'write-failed',
      };
      return;
    }
    if (!written) {
      result = { kind: 'already' }; // another tab without locks won
      return;
    }
    const back = await store.getMany(puts.map(([key]) => key));
    if (puts.some(([key, value]) => back.get(key) !== value)) {
      await store.writeBatch(
        [],
        puts.map(([key]) => key),
        { durability: 'strict' }
      ); // safe: IndexedDB had no MOVE keys
      recordDiagnostic('error', 'Storage migration read-back mismatch; using localStorage');
      result = { kind: 'fallback', reason: 'readback' };
      return;
    }
    writeMigratedHint(at);
    recordDiagnostic(
      'info',
      `Storage migrated: ${marker.count} keys, ${marker.chars} chars, ${Math.round(performance.now() - started)} ms`
    );
    updateMigrationReport({ copied: marker.count, restored });
    result = restored
      ? { kind: 'restored', count: marker.count }
      : { kind: 'copied', count: marker.count, chars: marker.chars };
  };
  if (locks) await locks.run(MIGRATE_LOCK_NAME, body);
  else await body();
  return result;
}

// ---- reconcile after a downgrade -------------------------------------------------------------------

/** Index and cloud-sync bookkeeping: IndexedDB stays the truth for these. */
const SKIP_FAMILIES = new Set([
  'bpmn-studio.workspace',
  'bpmn-studio.sync.meta',
  'bpmn-studio.sync.deletes',
]);
const SYNC_FAMILY = 'bpmn-studio.sync';
const CONTENT_SET = new Set(CONTENT_FAMILIES);

interface KeyParts {
  family: string;
  version: number;
  id: string;
}
function parseKey(key: string): KeyParts | null {
  const match = FAMILY.exec(key);
  if (!match || SKIP_FAMILIES.has(match[1])) return null;
  return {
    family: match[1],
    version: Number(match[2]),
    id: match[3] ? match[3].slice(1) : DEFAULT_DIAGRAM_ID,
  };
}
function groupByDiagram(keys: Iterable<string>): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const key of keys) {
    const parts = parseKey(key);
    if (parts) groups.set(parts.id, [...(groups.get(parts.id) ?? []), key]);
  }
  return groups;
}
const isContent = (key: string): boolean => CONTENT_SET.has(parseKey(key)?.family ?? '');

/** Same family and diagram at a different top version on the two sides: a newer build owns that data. */
function versionsDiffer(a: readonly string[], b: readonly string[]): boolean {
  const top = (keys: readonly string[]) => {
    const found = new Map<string, number>();
    for (const key of keys) {
      const parts = parseKey(key);
      if (parts) found.set(parts.family, Math.max(found.get(parts.family) ?? 0, parts.version));
    }
    return found;
  };
  const topA = top(a);
  for (const [family, version] of top(b))
    if (topA.has(family) && topA.get(family) !== version) return true;
  return false;
}

interface IndexEntry {
  name: string;
  updatedAt: string;
  order: number;
}
function entryOf(value: unknown, order: number): IndexEntry | null {
  const v = value as { name?: unknown; updatedAt?: unknown } | null;
  return typeof v === 'object' &&
    v !== null &&
    typeof v.name === 'string' &&
    typeof v.updatedAt === 'string'
    ? { name: v.name, updatedAt: v.updatedAt, order }
    : null;
}
function parseJson(raw: string | null | undefined): unknown {
  try {
    return raw == null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}
function legacyEntries(raw: string | null | undefined): Map<string, IndexEntry> {
  const found = new Map<string, IndexEntry>();
  const list = (parseJson(raw) as { diagrams?: unknown } | null)?.diagrams;
  if (!Array.isArray(list)) return found;
  list.forEach((item: { id?: unknown }, order) => {
    const entry = entryOf(item, order);
    if (entry && typeof item?.id === 'string') found.set(item.id, entry);
  });
  return found;
}
/** The 2b reader over the port: per-diagram entries win over the legacy index. */
function idbEntries(port: CachedPort): Map<string, IndexEntry> {
  const found = legacyEntries(port.get(WORKSPACE_STORAGE_KEY));
  for (const key of port.keys()) {
    if (!key.startsWith(WORKSPACE_ENTRY_PREFIX)) continue;
    const value = parseJson(port.get(key)) as { order?: unknown } | null;
    const entry = entryOf(value, Number(value?.order));
    if (entry && Number.isFinite(entry.order))
      found.set(key.slice(WORKSPACE_ENTRY_PREFIX.length), entry);
  }
  return found;
}
function upsertEntry(port: CachedPort, id: string, name: string, updatedAt: string): void {
  const all = idbEntries(port);
  const order =
    all.get(id)?.order ?? Math.max(Date.now(), ...[...all.values()].map((e) => e.order + 1));
  port.set(workspaceEntryKey(id), JSON.stringify({ version: 1, id, name, updatedAt, order }));
}
const remap = (key: string, id: string): string => `${key.replace(/@.*$/, '')}@${id}`;
const defaultNewId = (): string =>
  `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function reconcileBody(
  port: CachedPort,
  ls: Map<string, string>,
  deps: MigrateDeps
): Promise<string[]> {
  await port.refresh([], [MIGRATION_MARKER_KEY]);
  const marker = parseJson(port.get(MIGRATION_MARKER_KEY)) as MigrationMarker | null;
  if (
    typeof marker !== 'object' ||
    marker === null ||
    typeof marker.manifest !== 'object' ||
    marker.manifest === null
  )
    return [];
  const changed = [...ls]
    .filter(([key, value]) => marker.manifest[key] !== fingerprint(value))
    .map(([key]) => key);
  if (changed.length === 0) return []; // every normal boot
  const now = deps.now ?? (() => new Date().toISOString());
  const newId = deps.newId ?? defaultNewId;
  const lsIndex = legacyEntries(ls.get(WORKSPACE_STORAGE_KEY));
  const lsGroups = groupByDiagram(ls.keys());
  const idbGroups = groupByDiagram(port.keys().filter(isMoveKey));
  const reconciled: string[] = [];
  const copies: { id: string; name: string }[] = [];

  const adopt = (id: string, lsSet: readonly string[], idbSet: readonly string[]): void => {
    for (const key of lsSet) port.set(key, ls.get(key) as string);
    // Inside an adopted diagram, a key the older build removed is removed.
    for (const key of idbSet) if (key in marker.manifest && !lsSet.includes(key)) port.remove(key);
    const entry = lsIndex.get(id) ?? idbEntries(port).get(id);
    upsertEntry(
      port,
      id,
      entry?.name ?? (id === DEFAULT_DIAGRAM_ID ? t('workspace.defaultName') : id),
      entry?.updatedAt ?? now()
    );
  };

  for (const id of groupByDiagram(changed).keys()) {
    const lsSet = lsGroups.get(id) ?? [];
    const idbSet = idbGroups.get(id) ?? [];
    if (lsSet.length === 0) continue; // removing a whole diagram never propagates
    // View-state (draft, arranged, sync) never decides: the app writes it on a plain open.
    if (!changed.some((key) => parseKey(key)?.id === id && isContent(key))) continue;
    if (versionsDiffer(lsSet, idbSet)) {
      recordDiagnostic('warn', 'Storage reconcile skipped a diagram written by a newer version');
      continue;
    }
    if (idbSet.length === 0) {
      adopt(id, lsSet, idbSet);
      reconciled.push(id);
    } else if (
      lsSet.length === idbSet.length &&
      lsSet.every((key) => port.get(key) === ls.get(key))
    ) {
      // identical: only the manifest below moves
    } else if (
      idbSet
        .filter(isContent)
        .every(
          (key) =>
            key in marker.manifest && marker.manifest[key] === fingerprint(port.get(key) ?? '')
        )
    ) {
      adopt(id, lsSet, idbSet);
      reconciled.push(id);
    } else {
      const lsEntry = lsIndex.get(id);
      const idbEntry = idbEntries(port).get(id);
      const lsWins = Date.parse(lsEntry?.updatedAt ?? '') > Date.parse(idbEntry?.updatedAt ?? ''); // NaN or tie: IndexedDB
      const loser = new Map(
        (lsWins ? idbSet : lsSet).map((key) => [
          key,
          (lsWins ? port.get(key) : ls.get(key)) as string,
        ])
      );
      const copyId = newId();
      for (const [key, value] of loser)
        if (parseKey(key)?.family !== SYNC_FAMILY) port.set(remap(key, copyId), value);
      if (lsWins) adopt(id, lsSet, idbSet);
      const kept = lsWins ? idbEntry : lsEntry;
      const base = kept?.name ?? (id === DEFAULT_DIAGRAM_ID ? t('workspace.defaultName') : id);
      const name = `${base} ${t('storage.migrate.copySuffix')}`;
      upsertEntry(port, copyId, name, kept?.updatedAt ?? now());
      reconciled.push(id);
      copies.push({ id: copyId, name });
    }
  }

  const lsActive = activeIdOf(ls);
  const known = lsActive === null ? undefined : idbEntries(port).get(lsActive);
  if (lsActive !== null && lsActive !== marker.lsActiveId && known) {
    // The reader honours the active pointer only once a per-diagram entry exists.
    upsertEntry(port, lsActive, known.name, known.updatedAt);
    port.set(WORKSPACE_ACTIVE_KEY, JSON.stringify({ version: 1, id: lsActive }));
  }
  marker.manifest = Object.fromEntries([...ls].map(([key, value]) => [key, fingerprint(value)]));
  marker.lsActiveId = lsActive;
  port.set(MIGRATION_MARKER_KEY, JSON.stringify(marker));
  if (!(await port.flush())) recordDiagnostic('warn', 'Storage reconcile could not be saved yet');
  updateMigrationReport({ reconciled, copies });
  recordDiagnostic(
    'info',
    `Storage reconciled after downgrade: ${reconciled.length} diagrams, ${copies.length} copies`
  );
  return reconciled;
}

/** Merges what an older build wrote to localStorage into the IndexedDB port, per diagram. Writes go through the port so other tabs hear it. */
export async function reconcileAfterDowngrade(
  port: CachedPort,
  deps: MigrateDeps = {}
): Promise<string[]> {
  const ls = readLocalMoveKeys(deps.ls ?? localStorageReader());
  if (ls === null || ls.size === 0) return [];
  const locks = deps.locks === undefined ? browserTabLocks() : deps.locks;
  let result: string[] = [];
  const body = async (): Promise<void> => {
    result = await reconcileBody(port, ls, deps);
  };
  if (locks) await locks.run(MIGRATE_LOCK_NAME, body);
  else await body();
  return result;
}
