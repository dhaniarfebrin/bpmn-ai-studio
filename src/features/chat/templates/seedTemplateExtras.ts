import type { Locale } from '@/i18n';
import { useDmnStore } from '@/features/dmn/dmnStore';
import { useFormsStore } from '@/features/forms/formsStore';
import type { ExecutionTarget } from '@/lib/bpmnModdle';
import { recordDiagnostic } from '@/lib/diagnostics';
import { buildDmnXml } from '@/lib/dmn/dmnFromOps';
import { loadDmn, saveDmn } from '@/lib/dmn/dmnStorage';
import { saveManyForms } from '@/lib/forms/formStorage';
import { getTemplateExtras, listTemplates } from './index';

export interface SeededExtras {
  forms: boolean;
  /** `kept`: the diagram already had decisions (Reset keeps them by default), so the sample was not written. */
  decision: 'none' | 'seeded' | 'kept';
}

/**
 * Writes the sample forms and the decision of a template next to the diagram just loaded. A stored
 * decision document is never replaced. A refused write (quota, stale tab) is recorded, never thrown:
 * the diagram is already in place. Returns what was seeded.
 */
export async function seedTemplateExtras(
  templateId: string,
  locale: Locale,
  target: ExecutionTarget,
): Promise<SeededExtras> {
  const seeded: SeededExtras = { forms: false, decision: 'none' };
  try {
    const { forms, names, decisionOps } = getTemplateExtras(templateId, locale);
    if (forms.length > 0) {
      if (saveManyForms(forms, names)) {
        seeded.forms = true;
        useFormsStore.getState().reloadForms();
      } else recordDiagnostic('warn', `Template forms not saved: ${templateId}`);
    }
    if (decisionOps && loadDmn()) {
      seeded.decision = 'kept';
    } else if (decisionOps) {
      const title = listTemplates(locale).find((item) => item.id === templateId)?.title ?? templateId;
      const xml = await buildDmnXml(decisionOps, target, title);
      if (saveDmn(xml, target)) {
        seeded.decision = 'seeded';
        useDmnStore.getState().reload();
      } else recordDiagnostic('warn', `Template decision not saved: ${templateId}`);
    }
  } catch (err) {
    recordDiagnostic('warn', `Template extras failed: ${templateId}`, err instanceof Error ? err.message : String(err));
  }
  return seeded;
}
