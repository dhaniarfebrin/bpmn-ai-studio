import { uniqueKey, type Field } from '@/lib/forms/formSpec';
import { suggestKey } from './keySuggest';
import { PALETTE_ITEMS } from './palette';

/** The palette item that looks like this field: its icon and its name. */
export function itemOf(field: Field) {
  return (
    PALETTE_ITEMS.find(
      (i) => i.kind === field.kind && (i.props?.format ?? undefined) === field.format
    ) ?? PALETTE_ITEMS.find((i) => i.kind === field.kind)
  );
}

const PALETTE_KEY_BASES = PALETTE_ITEMS.map((i) => i.key);
/** A key the editor made (from the label, or the palette's own default) and the user has not written themselves. */
export function isAutoKey(field: Field, others: ReadonlySet<string>): boolean {
  if (field.key === uniqueKey(suggestKey(field.label, field.kind), others)) return true;
  return (
    field.origin === 'user' &&
    PALETTE_KEY_BASES.some((b) => new RegExp(`^${b}\\d*$`).test(field.key))
  );
}
