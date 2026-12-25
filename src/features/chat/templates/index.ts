import type { Locale } from '@/i18n';
import { RichGraph } from '@/lib/richGraphSchema';
import { FORM_SCHEMA_VERSION, FormSpecSchema, type FormSpec } from '@/lib/forms/formSpec';
import { parseDmnOps, type DmnOp } from '@/lib/dmn/dmnOps';
import leaveRequest from './leave-request.json';
import purchaseOrder from './purchase-order.json';
import customerComplaint from './customer-complaint.json';
import employeeOnboarding from './employee-onboarding.json';
import invoiceApproval from './invoice-approval.json';
import itIncident from './it-incident.json';
import pengadaanBarangJasa from './pengadaan-barang-jasa.json';
import perizinan from './perizinan.json';
import klaimBpjsKaryawan from './klaim-bpjs-karyawan.json';
import reimburseBiaya from './reimburse-biaya.json';

export interface TemplateSummary {
  id: string;
  title: string;
  summary: string;
}

// Each template file is a RichGraph whose words are { en, id } pairs, so both
// languages share one structure by construction.
interface TemplateFile {
  id: string;
  title: { en: string; id: string };
  summary: { en: string; id: string };
  graph: unknown;
  // Sample content seeded with the diagram: one form per user task (by task id, words as
  // { en, id } pairs) and one `addDecision` op. Optional: the first six templates have neither.
  forms?: Record<string, unknown>;
  decision?: unknown;
}

const TEMPLATES: TemplateFile[] = [
  leaveRequest,
  purchaseOrder,
  customerComplaint,
  employeeOnboarding,
  invoiceApproval,
  itIncident,
  pengadaanBarangJasa,
  perizinan,
  klaimBpjsKaryawan,
  reimburseBiaya,
];

function localize(value: unknown, locale: Locale): unknown {
  if (Array.isArray(value)) return value.map((item) => localize(item, locale));
  if (typeof value !== 'object' || value === null) return value;
  const record = value as Record<string, unknown>;
  if (typeof record.en === 'string' && typeof record.id === 'string') return record[locale];
  return Object.fromEntries(
    Object.entries(record).map(([key, item]) => [key, localize(item, locale)]),
  );
}

export function listTemplates(locale: Locale): TemplateSummary[] {
  return TEMPLATES.map(({ id, title, summary }) => ({
    id,
    title: title[locale],
    summary: summary[locale],
  }));
}

export function getTemplate(id: string, locale: Locale): RichGraph {
  const template = TEMPLATES.find((item) => item.id === id);
  if (!template) throw new Error(`Unknown template: ${id}`);
  const now = new Date().toISOString();
  return RichGraph.parse(
    localize(
      {
        ...(template.graph as object),
        // Model-facing text stays English whatever the UI language.
        meta: {
          createdAt: now,
          updatedAt: now,
          originalPrompt: `Template: ${template.title.en}`,
          editHistory: [],
        },
      },
      locale,
    ),
  );
}

export interface TemplateExtras {
  forms: FormSpec[];
  /** Task name by task id, for the forms store. */
  names: Record<string, string>;
  decisionOps: DmnOp[] | null;
}

/** Sample forms and the decision of a template, in `locale`. Throws when the template content is invalid. */
export function getTemplateExtras(id: string, locale: Locale): TemplateExtras {
  const template = TEMPLATES.find((item) => item.id === id);
  if (!template) throw new Error(`Unknown template: ${id}`);
  const graph = getTemplate(id, locale);
  const nameOf = new Map(graph.elements.map((el) => [el.id, el.name]));
  const forms: FormSpec[] = [];
  const names: Record<string, string> = {};
  for (const [taskId, raw] of Object.entries(template.forms ?? {})) {
    const form = localize(raw, locale) as { fields: Record<string, unknown>[] };
    forms.push(
      FormSpecSchema.parse({
        ...form,
        schemaVersion: FORM_SCHEMA_VERSION,
        taskId,
        meta: {},
        fields: form.fields.map((field) => ({ id: `f_${String(field.key)}`, origin: 'user', ...field })),
      }),
    );
    names[taskId] = nameOf.get(taskId) ?? taskId;
  }
  let decisionOps: DmnOp[] | null = null;
  if (template.decision !== undefined) {
    const parsed = parseDmnOps([localize(template.decision, locale)]);
    if (!parsed.ok) throw new Error(`Template ${id}: ${parsed.error}`);
    decisionOps = parsed.ops;
  }
  return { forms, names, decisionOps };
}
