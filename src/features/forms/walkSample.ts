import type { FormValue, FormValues } from '@/lib/forms/formConditions';
import type { Field, FormSpec } from '@/lib/forms/formSpec';
import { resolveDateBound } from './fieldRules';

/**
 * Dummy data for the walkthrough, made from the field alone (kind, key, label, rules): no model, no randomness. The
 * same form gives the same values on the same day, so a demo can be rehearsed. Every value passes the field's own rules.
 */

const DAY_MS = 86_400_000;

const PRESET_SAMPLE: Record<string, string> = {
  email: 'rina.wijaya@example.com',
  phoneId: '081234567890',
  nik: '3174012345678901',
  postalCodeId: '12950',
  npwp: '01.234.567.8-901.000',
};

/** Text by what the field is called: a person, a company, a place. Matches English and Indonesian words. */
const TEXT_GUESS: [RegExp, string][] = [
  [/\b(e-?mail|surel)\b/i, 'rina.wijaya@example.com'],
  [/\b(phone|mobile|telp|telepon|hp|whatsapp)\b/i, '081234567890'],
  [/\b(website|url|link|tautan)\b/i, 'https://example.com'],
  [/\b(address|alamat)\b/i, 'Jl. Sudirman No. 12, Jakarta'],
  [
    /\b(company|vendor|supplier|pemasok|perusahaan|customer|pelanggan|client|klien)\b/i,
    'PT Nusantara Jaya',
  ],
  [/\b(employee|applicant|requester|name|nama|pemohon|pegawai|karyawan|pelapor)\b/i, 'Rina Wijaya'],
  [/\b(department|divisi|departemen|unit)\b/i, 'Operations'],
  [/\b(subject|title|judul|perihal)\b/i, 'Request for review'],
  [/\b(number|nomor|no|id|code|kode|ref|reference)\b/i, 'REF-2026-0142'],
];

const clampText = (text: string, field: Field): string => {
  const { minLength, maxLength } = field.rules ?? {};
  let out = text;
  if (maxLength !== undefined && out.length > maxLength) out = out.slice(0, maxLength);
  if (minLength !== undefined && out.length < minLength) out = out.padEnd(minLength, '.');
  return out;
};

const splitCamel = (key: string) => key.replace(/([a-z0-9])([A-Z])/g, '$1 $2');

function sampleText(field: Field): string {
  const rules = field.rules ?? {};
  if (rules.preset && PRESET_SAMPLE[rules.preset]) return PRESET_SAMPLE[rules.preset];
  if (field.format === 'email') return PRESET_SAMPLE.email;
  if (field.format === 'phone') return PRESET_SAMPLE.phoneId;
  if (field.format === 'url') return 'https://example.com';
  const hint = `${splitCamel(field.key)} ${field.label}`;
  const guess = TEXT_GUESS.find(([re]) => re.test(hint));
  if (guess) return clampText(guess[1], field);
  return clampText(field.label ? `Sample ${field.label.toLowerCase()}` : 'Sample text', field);
}

function sampleNumber(field: Field): number {
  const { min, max, step, decimals } = field.rules ?? {};
  let n =
    field.kind === 'currency'
      ? field.currency === 'IDR' || !field.currency
        ? 2_500_000
        : 1_500
      : 3;
  if (/\b(age|umur|usia)\b/i.test(splitCamel(field.key))) n = 29;
  if (min !== undefined && n < min) n = min;
  if (max !== undefined && n > max) n = max;
  if (step && step > 0 && min !== undefined) n = min + Math.round((n - min) / step) * step;
  const places = decimals ?? 0;
  const factor = 10 ** places;
  return Math.round(n * factor) / factor;
}

/** An ISO date near `today`: a start date tomorrow, an end date a few days later, always inside the field's bounds. */
function sampleDate(field: Field, today: Date): string {
  const rules = field.rules ?? {};
  const isEnd = /end|until|\bto\b|return|akhir|sampai|selesai|due|deadline/i.test(
    `${splitCamel(field.key)} ${field.label}`
  );
  const base = resolveDateBound('today', today);
  const shift = (iso: string, days: number) =>
    new Date(new Date(`${iso}T12:00:00Z`).getTime() + days * DAY_MS).toISOString().slice(0, 10);
  let date = shift(base, isEnd ? 5 : 1);
  const min = rules.dateMin ? resolveDateBound(rules.dateMin, today) : undefined;
  const max = rules.dateMax ? resolveDateBound(rules.dateMax, today) : undefined;
  if (min && date < min) date = isEnd ? shift(min, 4) : min;
  if (max && date > max) date = max;
  return date;
}

/** The sample value of one field, or undefined when it has none (layout, files, a display field with no source data). */
export function sampleValue(field: Field, data: FormValues, today: Date): FormValue {
  if (field.kind === 'display') return data[field.key];
  if (field.defaultValue !== undefined && field.kind !== 'file') return field.defaultValue;
  switch (field.kind) {
    case 'text':
    case 'textarea':
      return field.kind === 'textarea'
        ? clampText('A short sample text, written only for this demo.', field)
        : sampleText(field);
    case 'number':
    case 'currency':
      return sampleNumber(field);
    case 'date':
      return sampleDate(field, today);
    case 'boolean':
      return true;
    case 'select':
    case 'radio':
      return field.options?.[0]?.value;
    case 'checklist':
      return field.options?.[0] ? [field.options[0].value] : [];
    default:
      return undefined;
  }
}

/**
 * Values for a whole form. `display` fields read the data collected by the earlier steps (`data`, by key), so what an
 * applicant typed in step one shows in step three.
 */
export function sampleValues(form: FormSpec, data: FormValues, today: Date): FormValues {
  const out: FormValues = {};
  for (const f of form.fields) {
    const v = sampleValue(f, data, today);
    if (v !== undefined) out[f.key] = v;
  }
  return out;
}
