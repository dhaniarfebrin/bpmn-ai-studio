import { beforeEach, describe, expect, it } from 'vitest';
import {
  DIAGNOSTICS_STORAGE_KEY,
  clearDiagnostics,
  formatDiagnostics,
  getDiagnostics,
  recordDiagnostic,
} from './diagnostics';

beforeEach(() => {
  localStorage.clear();
  clearDiagnostics();
});

describe('diagnostics', () => {
  it('keeps entries in order with their detail', () => {
    recordDiagnostic('warn', 'Layout fallback', 'edge-through-shape');
    recordDiagnostic('error', 'Prompt failed', 'timed out');

    const entries = getDiagnostics();
    expect(entries).toHaveLength(2);
    expect(entries[0].level).toBe('warn');
    expect(entries[1].message).toBe('Prompt failed');

    const text = formatDiagnostics();
    expect(text).toMatch(/^version: \d+\.\d+\.\d+/);
    expect(text).toContain('WARN Layout fallback');
    expect(text).toContain('  edge-through-shape');
    expect(text).toContain('ERROR Prompt failed');
  });

  it('persists across a reload and caps the log', () => {
    recordDiagnostic('info', 'first');
    expect(localStorage.getItem(DIAGNOSTICS_STORAGE_KEY)).toContain('first');

    for (let index = 0; index < 60; index += 1) recordDiagnostic('info', `entry-${index}`);
    expect(getDiagnostics().length).toBe(50);
    expect(getDiagnostics().at(-1)?.message).toBe('entry-59');
  });

  it('evicts info entries before warnings and errors', () => {
    recordDiagnostic('error', 'Prompt failed');
    for (let index = 0; index < 60; index += 1) recordDiagnostic('info', `usage-${index}`);
    const entries = getDiagnostics();
    expect(entries.length).toBe(50);
    expect(entries[0].message).toBe('Prompt failed');
    expect(entries.at(-1)?.message).toBe('usage-59');
  });

  it('survives malformed stored data and an explicit clear', () => {
    localStorage.setItem(DIAGNOSTICS_STORAGE_KEY, '{not json');
    expect(() => clearDiagnostics()).not.toThrow();

    recordDiagnostic('error', 'kept');
    clearDiagnostics();
    expect(getDiagnostics()).toHaveLength(0);
    expect(formatDiagnostics()).toBe('No diagnostics recorded.');
  });
});
