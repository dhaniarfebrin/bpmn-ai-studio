import { versionLabel } from './appInfo';

const STORAGE_KEY = 'bpmn-studio.diagnostics.v1';
const MAX_ENTRIES = 50;

export type DiagnosticLevel = 'error' | 'warn' | 'info';

export interface DiagnosticEntry {
  at: string;
  level: DiagnosticLevel;
  message: string;
  detail?: string;
}

function getStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function isEntry(value: unknown): value is DiagnosticEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<DiagnosticEntry>;
  return (
    typeof entry.at === 'string' &&
    (entry.level === 'error' || entry.level === 'warn' || entry.level === 'info') &&
    typeof entry.message === 'string'
  );
}

function loadEntries(): DiagnosticEntry[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const parsed: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isEntry).slice(-MAX_ENTRIES) : [];
  } catch {
    return [];
  }
}

let entries: DiagnosticEntry[] = loadEntries();
const listeners = new Set<() => void>();

function persist(): void {
  try {
    getStorage()?.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Diagnostics are best-effort; a full store must not break the app.
  }
}

/** Keeps a small local log so a beta tester can attach a failure report. */
export function recordDiagnostic(
  level: DiagnosticLevel,
  message: string,
  detail?: string,
): void {
  entries = [...entries, { at: new Date().toISOString(), level, message, detail }];
  // Routine info (per-call usage) must not push out the warnings and errors a tester reports.
  while (entries.length > MAX_ENTRIES) {
    const oldestInfo = entries.findIndex((entry) => entry.level === 'info');
    entries.splice(oldestInfo === -1 ? 0 : oldestInfo, 1);
  }
  persist();
  for (const listener of listeners) listener();
}

export function getDiagnostics(): readonly DiagnosticEntry[] {
  return entries;
}

export function subscribeDiagnostics(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function clearDiagnostics(): void {
  entries = [];
  persist();
  for (const listener of listeners) listener();
}

export function formatDiagnostics(): string {
  if (entries.length === 0) return 'No diagnostics recorded.';
  const lines = entries.map((entry) => {
    const line = `${entry.at} ${entry.level.toUpperCase()} ${entry.message}`;
    return entry.detail ? `${line}\n  ${entry.detail}` : line;
  });
  return [`version: ${versionLabel()}`, ...lines].join('\n');
}

export function copyDiagnostics(): Promise<boolean> {
  return copyText(formatDiagnostics());
}

/** Clipboard with a selection fallback for browsers that block the async API. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the selection copy
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand('copy');
    area.remove();
    return copied;
  } catch {
    return false;
  }
}

export const DIAGNOSTICS_STORAGE_KEY = STORAGE_KEY;
