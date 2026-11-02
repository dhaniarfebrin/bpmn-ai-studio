import { useSyncExternalStore } from 'react';
import { en } from './en';
import { id } from './id';
import { panelEn } from './panel.en';
import { panelId } from './panel.id';
import { detectLocale, type Locale } from './locale';

export { detectLocale } from './locale';
export type { Locale } from './locale';
export { en } from './en';
export { id } from './id';
export type MessageKey = keyof typeof en;
export type PanelKey = keyof typeof panelEn;

const dictionaries: Record<Locale, Record<MessageKey | PanelKey, string>> = {
  en: { ...en, ...panelEn },
  id: { ...id, ...panelId },
};

// The store pushes its persisted locale here, so this module never imports the
// store: lib modules (workspace, providerErrors, ...) can import it without a
// cycle, and tsx selfchecks can load them without the store graph.
// Relative imports only: tsx selfchecks do not resolve '@/'.
let current: Locale = detectLocale();
const listeners = new Set<() => void>();

export function setCurrentLocale(locale: Locale): void {
  if (locale === current) return;
  current = locale;
  listeners.forEach((listener) => listener());
}

export function getCurrentLocale(): Locale {
  return current;
}

// Runs `build` with another language for `t`, then restores the current one. Nothing is notified:
// for text the user never sees, such as what is sent to the model as history.
export function withLocale<T>(locale: Locale, build: () => T): T {
  const previous = current;
  current = locale;
  try {
    return build();
  } finally {
    current = previous;
  }
}

export function t(key: MessageKey | PanelKey, vars?: Record<string, string | number>): string {
  const text = dictionaries[current][key];
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Subscribing re-renders the caller when the locale changes; t then reads it.
export function useT(): typeof t {
  useSyncExternalStore(subscribe, getCurrentLocale);
  return t;
}
