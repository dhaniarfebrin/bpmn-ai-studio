import { afterEach, describe, expect, it } from 'vitest';
import { en } from './en';
import { id } from './id';
import { detectLocale, t, withLocale } from './index';
import { useAppStore } from '@/store/useAppStore';

afterEach(() => useAppStore.setState({ locale: 'en' }));

describe('dictionaries', () => {
  it('have the same keys', () => {
    expect(Object.keys(id).sort()).toEqual(Object.keys(en).sort());
  });

  it('have no empty Indonesian value', () => {
    for (const [key, value] of Object.entries(id)) {
      expect(value.trim(), key).not.toBe('');
    }
  });

  it('translate the keys that once repeated the English text', () => {
    const translated = [
      'dialog.reset.title',
      'dialog.reset.confirm',
      'canvas.reset',
      'target.label',
      'friendly.aBoundaryEvent',
      'canvas.layoutFallback',
      'errors.importBlocked',
      'semantic.linkNoName',
      'semantic.linkPairing',
      'semantic.eventSubprocessStart',
      'skipped.unsupported',
      'skipped.definitions',
      'placeholder.kind.implementation',
      'placeholder.kind.scriptFormat',
    ] as const;
    for (const key of translated) expect(id[key], key).not.toBe(en[key]);
  });

  it('call the engine "Mesin" everywhere in Indonesian', () => {
    expect(id['target.label']).toBe('Mesin');
    expect(id['target.blocked.title']).toMatch(/^Mesin/);
  });

  it('use the same placeholders in both languages', () => {
    const vars = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(vars(id[key]), key).toEqual(vars(en[key]));
    }
  });
});

describe('detectLocale', () => {
  it('maps Indonesian languages to id and everything else to en', () => {
    expect(detectLocale('id')).toBe('id');
    expect(detectLocale('id-ID')).toBe('id');
    expect(detectLocale('en-US')).toBe('en');
    expect(detectLocale('fr')).toBe('en');
  });
});

describe('t', () => {
  it('interpolates placeholders', () => {
    expect(t('ops.more', { n: 2 })).toBe('+2 more changes');
  });

  it('returns the Indonesian string when the locale is id', () => {
    useAppStore.setState({ locale: 'id' });
    expect(t('ops.more', { n: 2 })).toBe(id['ops.more'].replace('{n}', '2'));
    expect(t('onboarding.accept')).toBe('Saya mengerti');
  });

  it('withLocale translates in another language and then restores the current one', () => {
    useAppStore.setState({ locale: 'id' });
    expect(withLocale('en', () => t('ops.more', { n: 2 }))).toBe('+2 more changes');
    expect(t('onboarding.accept')).toBe('Saya mengerti');
    expect(() => withLocale('en', () => { throw new Error('x'); })).toThrow('x');
    expect(t('onboarding.accept')).toBe('Saya mengerti');
  });

  it('persists the chosen locale through the store', () => {
    useAppStore.getState().setLocale('id');
    expect(useAppStore.getState().locale).toBe('id');
  });
});
