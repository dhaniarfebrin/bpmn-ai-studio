import type { DocLang } from '../model';
import { TEXT_EN, type TextKey } from './text.en';
import { TEXT_ID } from './text.id';

export type { TextKey };

const TABLES: Record<DocLang, Record<TextKey, string>> = { en: TEXT_EN, id: TEXT_ID };

export function textTable(lang: DocLang): Record<TextKey, string> {
  return TABLES[lang];
}

/** Replaces each `{name}` in a pattern with `vars[name]`; an unknown name stays as written. */
export function fill(pattern: string, vars: Record<string, string | number> = {}): string {
  return pattern.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : whole,
  );
}

/** One phrase in the document language, with its values filled in. */
export function phrase(lang: DocLang, key: TextKey, vars?: Record<string, string | number>): string {
  return fill(TABLES[lang][key], vars);
}
