import { recordDiagnostic } from './diagnostics';
import { migrateSnapshotsV1 } from './graphSnapshotStorage';
import { getStoragePort } from './storagePort';
import { migrateGraphV1, type MigrationStatus } from './storageSchema';
import { isTabStale, listDiagrams, scopedKey } from './workspace';

let failedWrites = 0;

/** Diagrams whose v2 write was refused in the last run: their v1 data is still in place. */
export function storageMigrationFailures(): number {
  return failedWrites;
}

const REPORTED: Partial<Record<MigrationStatus, { level: 'info' | 'warn'; text: string }>> = {
  migrated: { level: 'info', text: 'moved from storage v1 to v2' },
  failed: { level: 'warn', text: 'not moved to storage v2 (write refused, probably storage full); the v1 data is kept' },
  unreadable: { level: 'warn', text: 'storage v1 data cannot be read; left in place untouched' },
  blocked: { level: 'warn', text: 'storage v1 data left in place: the v2 data next to it is unreadable or from a newer version' },
};

/**
 * Moves the v1 graph and snapshots of every diagram in the workspace (not only the open one) to v2 and
 * removes each v1 key once its v2 copy is written. Runs at load; with nothing in v1 it only reads
 * keys. Chat, canvas draft, the arranged flag and the workspace index have no v2 and are not touched.
 */
export function migrateStorageV1(): void {
  failedWrites = 0;
  const port = getStoragePort();
  if (!port || isTabStale()) return;
  for (const diagram of listDiagrams()) {
    const scope = (base: string) => scopedKey(base, diagram.id);
    for (const [kind, migrate] of [
      ['graph', migrateGraphV1],
      ['snapshots', migrateSnapshotsV1],
    ] as const) {
      let status: MigrationStatus;
      try {
        status = migrate(port, scope);
      } catch {
        status = 'failed';
      }
      if (status === 'failed') failedWrites += 1;
      const report = REPORTED[status];
      if (report) recordDiagnostic(report.level, `Diagram ${diagram.id} ${kind}: ${report.text}`);
    }
  }
}
