export interface MigrationReport {
  copied: number;
  reconciled: string[];
  copies: { id: string; name: string }[];
  restored: boolean;
}

const EMPTY = (): MigrationReport => ({ copied: 0, reconciled: [], copies: [], restored: false });
let report: MigrationReport = EMPTY();

/** What the boot migration did, for the notice. Kept apart from migrate.ts so the app never loads the migration code for it. */
export const getMigrationReport = (): MigrationReport | null =>
  report.copied === 0 &&
  report.reconciled.length === 0 &&
  report.copies.length === 0 &&
  !report.restored
    ? null
    : report;
export function updateMigrationReport(patch: Partial<MigrationReport>): void {
  report = { ...report, ...patch };
}
export function resetMigrationReport(): void {
  report = EMPTY();
}
