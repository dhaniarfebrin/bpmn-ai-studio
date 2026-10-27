// Relative imports: lib modules reach this file from tsx selfchecks, which do not resolve '@/'.
import { useAppStore } from '../store/useAppStore';
import { en } from './en';
import { id } from './id';
import type { Locale } from './locale';

export { detectLocale } from './locale';
export type { Locale } from './locale';
export { en } from './en';
export { id } from './id';
export type MessageKey = keyof typeof en;

const dictionaries: Record<Locale, Record<MessageKey, string>> = { en, id };

// Reads the store locale at call time, so non-React modules can use it too.
export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  const text = dictionaries[useAppStore.getState().locale][key];
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

// Subscribing to the locale re-renders the caller when it changes; t then reads it.
export function useT(): typeof t {
  useAppStore((state) => state.locale);
  return t;
}
