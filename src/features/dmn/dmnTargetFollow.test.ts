import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadDmn, saveDmn } from '@/lib/dmn/dmnStorage';
import { resetPageState } from '@/lib/workspace';
import { useAppStore } from '@/store/useAppStore';
import { withLocale } from '@/i18n';
import { followImportedTarget, importedTargetText } from './dmnTargetFollow';
import { useDmnStore } from './dmnStore';

const fixture = (file: string) => readFileSync(path.resolve(__dirname, '../../lib/fixtures', file), 'utf8');
const FULL = fixture('dmn/full.dmn');
const C8 = fixture('dmn/c8.dmn');

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  useAppStore.setState({ richGraph: null, locale: 'en' });
  useDmnStore.setState(useDmnStore.getInitialState());
});

describe('followImportedTarget (a .bpmn file brings its own engine)', () => {
  it('does nothing without stored decisions or when they already match', async () => {
    expect(await followImportedTarget('c8')).toBeNull();
    saveDmn(FULL, 'none');
    expect(await followImportedTarget('none')).toBeNull();
  });

  it('writes plain decisions for the file engine', async () => {
    saveDmn(FULL, 'none');
    expect(await followImportedTarget('c7')).toEqual({ kind: 'converted', engine: 'c7' });
    const record = loadDmn();
    expect(record?.target).toBe('c7');
    expect(record?.xml).toContain('historyTimeToLive');
  });

  it('keeps decisions that hold engine settings the new engine would lose, and says so', async () => {
    saveDmn(C8, 'c8');
    const before = loadDmn()?.xml;
    const note = await followImportedTarget('none');
    expect(note).toEqual({ kind: 'kept', engine: 'none', was: 'c8' });
    expect(loadDmn()).toMatchObject({ xml: before, target: 'c8' });
    expect(withLocale('en', () => importedTargetText(note!))).toContain('Camunda 8 settings that would be lost');
    expect(withLocale('id', () => importedTargetText(note!))).toContain('pengaturan Camunda 8');
  });

  it('says what it did in the language of the screen', async () => {
    saveDmn(FULL, 'none');
    const note = await followImportedTarget('c8');
    expect(withLocale('en', () => importedTargetText(note!))).toBe('The stored decisions now use the engine of the file: Camunda 8.');
    expect(withLocale('id', () => importedTargetText(note!))).toContain('Camunda 8');
  });
});
