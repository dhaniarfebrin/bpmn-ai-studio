import { strToU8, zipSync } from 'fflate';
import { ensureEdgeWaypoints } from '@/lib/diGuard';
import { recordDiagnostic } from '@/lib/diagnostics';
import { downloadBlob } from '@/lib/download';
import type { ExecutionTarget } from '@/lib/bpmnModdle';
import { toFormJs } from '@/lib/forms/formJs';
import { linkFormsInXml } from '@/lib/forms/formLink';
import { loadForms } from '@/lib/forms/formStorage';
import { diagramFileName } from '@/lib/workspace';
import { t } from '@/i18n';
import { embedStoredDecisions } from '@/features/dmn/embedStoredDecisions';
import { useFormsStore } from './formsStore';

interface ZipModeler {
  saveXML(options: { format: boolean }): Promise<{ xml?: string }>;
}

export interface FormsZip {
  bytes: Uint8Array;
  linked: number;
  skipped: { taskId: string; reason: string }[];
  losses: string[];
}

/** The zip: `<diagram>.bpmn` with every form linked, and `forms/<formId>.form` for each linked task. Pure apart from reading the forms. */
export async function buildFormsZip(
  xml: string,
  forms: ReturnType<typeof loadForms>['forms'],
  target: ExecutionTarget,
  bpmnName: string
): Promise<FormsZip> {
  const result = await linkFormsInXml(xml, Object.keys(forms), target);
  const files: Record<string, Uint8Array> = { [bpmnName]: strToU8(result.xml) };
  const losses = new Set<string>();
  for (const { taskId, formId } of result.linked) {
    const built = toFormJs(forms[taskId], formId, target);
    built.losses.forEach((loss) => losses.add(loss));
    files[`forms/${formId}.form`] = strToU8(`${JSON.stringify(built.schema, null, 2)}\n`);
  }
  return { bytes: zipSync(files), linked: result.linked.length, skipped: result.skipped, losses: [...losses] };
}

export async function exportFormsZip(modeler: ZipModeler, target: ExecutionTarget) {
  try {
    const { xml } = await modeler.saveXML({ format: true });
    const bpmn = await embedStoredDecisions(await ensureEdgeWaypoints(xml ?? ''));
    const zip = await buildFormsZip(bpmn, loadForms().forms, target, diagramFileName('bpmn'));
    downloadBlob(new Blob([zip.bytes as BlobPart], { type: 'application/zip' }), diagramFileName('zip'));
    if (zip.skipped.length > 0) {
      const text = t('forms.zip.skipped', { tasks: zip.skipped.map((s) => `${s.taskId} (${s.reason})`).join(', ') });
      useFormsStore.getState().setNotice(text);
      recordDiagnostic('warn', 'Forms zip: tasks with their own form were left alone', text);
    }
    if (zip.losses.length > 0) recordDiagnostic('info', 'Forms zip: settings the form file cannot hold', zip.losses.join('; '));
  } catch (err: unknown) {
    console.error('Failed to export the BPMN with forms:', err);
    recordDiagnostic('error', 'BPMN + forms export failed', err instanceof Error ? err.message : String(err));
  }
}
