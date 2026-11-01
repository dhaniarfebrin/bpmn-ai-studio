import type { Field, FieldRules } from '@/lib/forms/formSpec';
import { isFilled, type FormValue } from '@/lib/forms/formConditions';

/** What each regex preset accepts. The model only picks a preset name; the pattern is written here. */
export const PRESET_PATTERNS: Record<NonNullable<FieldRules['preset']>, RegExp> = {
  email: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/,
  phoneId: /^(\+62|62|0)8\d{7,11}$/,
  nik: /^\d{16}$/,
  postalCodeId: /^\d{5}$/,
  npwp: /^\d{2}\.?\d{3}\.?\d{3}\.?\d-?\d{3}\.?\d{3}$|^\d{16}$/,
};

const URL_PATTERN = /^https?:\/\/\S+\.\S+$/i;
const DAY_MS = 86_400_000;

/** ISO date for a bound: `today`, `today+7`, `today-3` or a fixed date. */
export function resolveDateBound(bound: string, now = new Date()): string {
  if (!bound.startsWith('today')) return bound;
  const offset = bound === 'today' ? 0 : Number(bound.slice(5));
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return new Date(base.getTime() + offset * DAY_MS + 12 * 3_600_000).toISOString().slice(0, 10);
}

export interface FieldError {
  /** i18n key suffix after `forms.error.`. */
  code: string;
  params?: Record<string, string | number>;
}

function regexOk(pattern: string, value: string): boolean {
  try {
    return new RegExp(pattern).test(value);
  } catch {
    return true;
  }
}

/** The first problem with a value, or null. Pure; `now` is injectable for dates. */
export function validateValue(field: Field, value: FormValue, now = new Date()): FieldError | null {
  if (!isFilled(value)) return field.required ? { code: 'required' } : null;
  const rules = field.rules ?? {};
  switch (field.kind) {
    case 'text':
    case 'textarea': {
      const text = String(value);
      if (rules.minLength !== undefined && text.length < rules.minLength)
        return { code: 'minLength', params: { n: rules.minLength } };
      if (rules.maxLength !== undefined && text.length > rules.maxLength)
        return { code: 'maxLength', params: { n: rules.maxLength } };
      if (rules.preset && !PRESET_PATTERNS[rules.preset].test(text.trim()))
        return { code: `preset.${rules.preset}` };
      if (field.format === 'email' && !PRESET_PATTERNS.email.test(text.trim()))
        return { code: 'preset.email' };
      if (field.format === 'phone' && !PRESET_PATTERNS.phoneId.test(text.replace(/[\s-]/g, '')))
        return { code: 'preset.phoneId' };
      if (field.format === 'url' && !URL_PATTERN.test(text.trim())) return { code: 'url' };
      if (rules.pattern && !regexOk(rules.pattern, text)) return { code: 'format' };
      return null;
    }
    case 'number':
    case 'currency': {
      const n = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
      if (!Number.isFinite(n)) return { code: 'number' };
      if (rules.min !== undefined && n < rules.min)
        return { code: 'min', params: { n: rules.min } };
      if (rules.max !== undefined && n > rules.max)
        return { code: 'max', params: { n: rules.max } };
      return null;
    }
    case 'date': {
      const text = String(value);
      const min = rules.dateMin ? resolveDateBound(rules.dateMin, now) : undefined;
      const max = rules.dateMax ? resolveDateBound(rules.dateMax, now) : undefined;
      if (rules.disallowPast && text < resolveDateBound('today', now)) return { code: 'past' };
      if (min && text < min) return { code: 'dateMin', params: { date: min } };
      if (max && text > max) return { code: 'dateMax', params: { date: max } };
      return null;
    }
    default:
      return null;
  }
}
