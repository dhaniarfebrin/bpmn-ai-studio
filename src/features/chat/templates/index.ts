import type { Locale } from '@/i18n';
import { RichGraph } from '@/lib/richGraphSchema';
import leaveRequest from './leave-request.json';
import purchaseOrder from './purchase-order.json';
import customerComplaint from './customer-complaint.json';
import employeeOnboarding from './employee-onboarding.json';
import invoiceApproval from './invoice-approval.json';
import itIncident from './it-incident.json';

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
}

const TEMPLATES: TemplateFile[] = [
  leaveRequest,
  purchaseOrder,
  customerComplaint,
  employeeOnboarding,
  invoiceApproval,
  itIncident,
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
