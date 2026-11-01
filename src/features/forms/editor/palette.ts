import {
  AlignLeft,
  ArrowDownToLine,
  Banknote,
  Calendar,
  ChevronsUpDown,
  CircleDot,
  Heading,
  Hash,
  Info,
  ListChecks,
  Mail,
  Minus,
  Paperclip,
  Phone,
  ToggleRight,
  Type,
  type LucideIcon,
} from 'lucide-react';
import type { MessageKey } from '@/i18n';
import {
  keyFromLabel,
  uniqueKey,
  type Field,
  type FieldKind,
  type FieldOption,
  type FormSpec,
} from '@/lib/forms/formSpec';
import {
  addField,
  applyTemplate,
  type FieldDraft,
  type IdSource,
  type OpResult,
  type Placement,
} from '@/lib/forms/formOps';

export type PaletteGroup = 'basic' | 'choices' | 'more' | 'layout';
export const PALETTE_GROUPS: readonly PaletteGroup[] = ['basic', 'choices', 'more', 'layout'];

export interface PaletteItem {
  id: string;
  group: PaletteGroup;
  icon: LucideIcon;
  label: MessageKey;
  /** Extra words that find the item in the search box, English and Indonesian. */
  keywords: string;
  kind: FieldKind;
  /** English key the new field starts with (made unique against the form). */
  key: string;
  /** Props beyond kind, label and key. */
  props?: Partial<Omit<FieldDraft, 'kind' | 'label' | 'key'>>;
  /** Label of the new field: the item's own name, or an i18n key of another text. */
  fieldLabel?: MessageKey | '';
}

const sampleOptions = (labels: string[]): FieldOption[] =>
  labels.map((label) => ({ value: keyFromLabel(label), label }));

/** Everything the user can drop on the form, in the order the palette shows it. */
export const PALETTE_ITEMS: readonly PaletteItem[] = [
  {
    id: 'text',
    group: 'basic',
    icon: Type,
    label: 'forms.pal.text',
    keywords: 'text input string teks singkat',
    kind: 'text',
    key: 'shortText',
  },
  {
    id: 'textarea',
    group: 'basic',
    icon: AlignLeft,
    label: 'forms.pal.textarea',
    keywords: 'paragraph long text note textarea paragraf catatan',
    kind: 'textarea',
    key: 'notes',
  },
  {
    id: 'number',
    group: 'basic',
    icon: Hash,
    label: 'forms.pal.number',
    keywords: 'number numeric amount angka jumlah',
    kind: 'number',
    key: 'quantity',
  },
  {
    id: 'currency',
    group: 'basic',
    icon: Banknote,
    label: 'forms.pal.currency',
    keywords: 'money price cost rupiah idr uang harga biaya',
    kind: 'currency',
    key: 'amount',
    props: { currency: 'IDR', locale: 'id-ID', rules: { decimals: 0 } },
  },
  {
    id: 'date',
    group: 'basic',
    icon: Calendar,
    label: 'forms.pal.date',
    keywords: 'date calendar day tanggal',
    kind: 'date',
    key: 'date',
  },
  {
    id: 'email',
    group: 'basic',
    icon: Mail,
    label: 'forms.pal.email',
    keywords: 'email mail address surel',
    kind: 'text',
    key: 'email',
    props: { format: 'email', rules: { preset: 'email' } },
  },
  {
    id: 'phone',
    group: 'basic',
    icon: Phone,
    label: 'forms.pal.phone',
    keywords: 'phone telephone mobile telepon hp',
    kind: 'text',
    key: 'phone',
    props: { format: 'phone', rules: { preset: 'phoneId' } },
  },
  {
    id: 'select',
    group: 'choices',
    icon: ChevronsUpDown,
    label: 'forms.pal.select',
    keywords: 'dropdown select list pilihan daftar',
    kind: 'select',
    key: 'choice',
  },
  {
    id: 'radio',
    group: 'choices',
    icon: CircleDot,
    label: 'forms.pal.radio',
    keywords: 'radio single choice one of pilihan tunggal',
    kind: 'radio',
    key: 'option',
  },
  {
    id: 'checklist',
    group: 'choices',
    icon: ListChecks,
    label: 'forms.pal.checklist',
    keywords: 'checkbox checkboxes multiple several kotak centang',
    kind: 'checklist',
    key: 'options',
  },
  {
    id: 'boolean',
    group: 'choices',
    icon: ToggleRight,
    label: 'forms.pal.boolean',
    keywords: 'yes no boolean toggle switch ya tidak',
    kind: 'boolean',
    key: 'confirmed',
  },
  {
    id: 'file',
    group: 'more',
    icon: Paperclip,
    label: 'forms.pal.file',
    keywords: 'file upload attachment document unggah lampiran berkas',
    kind: 'file',
    key: 'attachment',
  },
  {
    id: 'display',
    group: 'more',
    icon: ArrowDownToLine,
    label: 'forms.pal.display',
    keywords: 'earlier step previous data read only display langkah sebelumnya',
    kind: 'display',
    key: 'fromEarlierStep',
  },
  {
    id: 'section',
    group: 'layout',
    icon: Heading,
    label: 'forms.pal.section',
    keywords: 'section heading title group bagian judul',
    kind: 'section',
    key: 'section',
  },
  {
    id: 'divider',
    group: 'layout',
    icon: Minus,
    label: 'forms.pal.divider',
    keywords: 'divider line separator rule garis pemisah',
    kind: 'divider',
    key: 'divider',
    fieldLabel: '',
  },
  {
    id: 'info',
    group: 'layout',
    icon: Info,
    label: 'forms.pal.info',
    keywords: 'info note callout text static informasi catatan',
    kind: 'info',
    key: 'infoNote',
    fieldLabel: '',
  },
];

export const paletteItem = (id: string): PaletteItem | undefined =>
  PALETTE_ITEMS.find((i) => i.id === id);

/** Items whose name or keywords hold every word of the query. */
export function searchPalette(
  query: string,
  labelOf: (item: PaletteItem) => string,
  items: readonly PaletteItem[] = PALETTE_ITEMS
): PaletteItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...items];
  return items.filter((item) => {
    const hay = `${labelOf(item)} ${item.keywords}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export interface DraftTexts {
  label: (key: MessageKey) => string;
}

/** The field a palette item creates, with its text in the interface language and an English key free in `spec`. */
export function draftFor(
  item: PaletteItem,
  spec: FormSpec | undefined,
  texts: DraftTexts,
  extra?: Partial<FieldDraft>
): FieldDraft {
  const taken = new Set(spec?.fields.map((f) => f.key) ?? []);
  const label = item.fieldLabel === '' ? '' : texts.label(item.fieldLabel ?? item.label);
  const draft: FieldDraft = {
    ...item.props,
    kind: item.kind,
    label,
    key: uniqueKey(item.key, taken),
    ...extra,
  };
  if (item.kind === 'select' || item.kind === 'radio' || item.kind === 'checklist')
    draft.options = sampleOptions([
      texts.label('forms.pal.option1'),
      texts.label('forms.pal.option2'),
      texts.label('forms.pal.option3'),
    ]);
  if (item.kind === 'info') draft.text = texts.label('forms.pal.infoText');
  return draft;
}

/** A field of an earlier form that a `display` field may show. */
export interface DisplaySource {
  field: Field;
  taskId: string;
}

/** The first earlier field this form does not already hold under that key, as the props of a `display` field. */
export function displaySource(
  spec: FormSpec,
  sources: readonly DisplaySource[]
): Partial<FieldDraft> | null {
  const used = new Set(spec.fields.map((f) => f.key));
  const found = sources.find((s) => !used.has(s.field.key));
  return found
    ? { key: found.field.key, label: found.field.label, sourceTaskId: found.taskId }
    : null;
}

export function addPaletteItem(
  spec: FormSpec,
  item: PaletteItem,
  texts: DraftTexts,
  at?: Placement & IdSource,
  extra?: Partial<FieldDraft>
): OpResult {
  return addField(spec, draftFor(item, spec, texts, extra), at);
}

/* Templates: a group of fields with standard English keys, inserted as one history step. */

export interface FieldTemplate {
  id: string;
  label: MessageKey;
  hint: MessageKey;
  drafts: (t: (key: MessageKey) => string) => FieldDraft[];
}

export const FIELD_TEMPLATES: readonly FieldTemplate[] = [
  {
    id: 'person',
    label: 'forms.tpl.person',
    hint: 'forms.tpl.person.hint',
    drafts: (t) => [
      { key: 'fullName', kind: 'text', label: t('forms.tpl.fullName'), required: true },
      {
        key: 'email',
        kind: 'text',
        label: t('forms.pal.email'),
        format: 'email',
        rules: { preset: 'email' },
      },
      {
        key: 'phone',
        kind: 'text',
        label: t('forms.pal.phone'),
        format: 'phone',
        rules: { preset: 'phoneId' },
      },
    ],
  },
  {
    id: 'address',
    label: 'forms.tpl.address',
    hint: 'forms.tpl.address.hint',
    drafts: (t) => [
      { key: 'address', kind: 'textarea', label: t('forms.tpl.street'), rows: 3 },
      { key: 'city', kind: 'text', label: t('forms.tpl.city'), width: 'half' },
      {
        key: 'postalCode',
        kind: 'text',
        label: t('forms.tpl.postalCode'),
        width: 'half',
        rules: { preset: 'postalCodeId' },
      },
    ],
  },
  {
    id: 'approval',
    label: 'forms.tpl.approval',
    hint: 'forms.tpl.approval.hint',
    drafts: (t) => [
      { key: 'approved', kind: 'boolean', label: t('forms.tpl.approved'), required: true },
      {
        key: 'approvalNote',
        kind: 'textarea',
        label: t('forms.tpl.note'),
        showIf: { field: 'approved', op: 'eq', value: false },
      },
    ],
  },
  {
    id: 'attachment',
    label: 'forms.tpl.attachment',
    hint: 'forms.tpl.attachment.hint',
    drafts: (t) => [
      {
        key: 'attachment',
        kind: 'file',
        label: t('forms.pal.file'),
        rules: { accept: ['pdf', 'image'], maxSizeMb: 5 },
      },
    ],
  },
  {
    id: 'dateRange',
    label: 'forms.tpl.dateRange',
    hint: 'forms.tpl.dateRange.hint',
    drafts: (t) => [
      {
        key: 'startDate',
        kind: 'date',
        label: t('forms.tpl.startDate'),
        required: true,
        width: 'half',
      },
      {
        key: 'endDate',
        kind: 'date',
        label: t('forms.tpl.endDate'),
        required: true,
        width: 'half',
      },
    ],
  },
];

export const templateById = (id: string): FieldTemplate | undefined =>
  FIELD_TEMPLATES.find((tpl) => tpl.id === id);

export function addTemplate(
  spec: FormSpec,
  template: FieldTemplate,
  t: (key: MessageKey) => string,
  at?: Placement & IdSource
): OpResult {
  return applyTemplate(spec, template.drafts(t), at);
}
