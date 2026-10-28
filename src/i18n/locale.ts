// Kept apart from index.ts so the store can read the default locale at creation
// time without an import cycle.
export type Locale = 'en' | 'id';

export function detectLocale(language: string = navigator.language): Locale {
  return /^id(-|$)/i.test(language) ? 'id' : 'en';
}
