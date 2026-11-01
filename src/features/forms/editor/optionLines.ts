import { FORM_LIMITS, uniqueKey, type FieldOption } from '@/lib/forms/formSpec';
import { suggestKey } from './keySuggest';

/** `value: label` or just `label`, one per line. Values stay unique against `taken`. */
export function parseOptionLines(text: string, taken: Iterable<string> = []): FieldOption[] {
  const used = new Set(taken);
  const out: FieldOption[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const colon = line.indexOf(':');
    const explicit = colon > 0 ? line.slice(0, colon).trim() : '';
    const label = (colon > 0 ? line.slice(colon + 1) : line).trim().slice(0, FORM_LIMITS.label);
    if (!label) continue;
    const value = uniqueKey(
      (explicit || suggestKey(label, 'option')).slice(0, FORM_LIMITS.optionValue),
      used
    );
    used.add(value);
    out.push({ value, label });
  }
  return out;
}
