import { strFromU8, unzipSync, zipSync } from 'fflate';
import { ensureEdgeWaypoints } from '@/lib/diGuard';
import { downloadBlob } from '@/lib/download';
import type { ExecutionTarget } from '@/lib/bpmnModdle';
import { toFormJs } from '@/lib/forms/formJs';
import { formIdFor } from '@/lib/forms/formLink';
import { loadForms } from '@/lib/forms/formStorage';
import type { DocModel } from '@/lib/reqdoc/model';
import { renderRaciCsv } from '@/lib/reqdoc/render/raciCsv';
import { renderMarkdown } from '@/lib/reqdoc/render/markdown';
import { buildSpecPack } from '@/lib/reqdoc/specPack';
import { diagramFileName } from '@/lib/workspace';
import { embedStoredDecisions } from '@/features/dmn/embedStoredDecisions';
import { buildFormsZip } from '@/features/forms/exportFormsZip';

/** `leave-request-prd.docx`: the diagram's file name stem, the template, the extension. */
export function reqdocFileName(doc: DocModel, ext: string): string {
  const stem = diagramFileName('x').replace(/\.x$/, '');
  return `${stem}-${doc.template}.${ext}`;
}

export function downloadMarkdown(doc: DocModel): void {
  downloadBlob(
    new Blob([renderMarkdown(doc)], { type: 'text/markdown;charset=utf-8' }),
    reqdocFileName(doc, 'md')
  );
}

/** The RACI matrix as `<stem>-raci.csv`; a no-op when the document has no rows. */
export function downloadRaciCsv(doc: DocModel): void {
  const csv = renderRaciCsv(doc);
  if (!csv) return;
  const stem = diagramFileName('x').replace(/\.x$/, '');
  downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${stem}-raci.csv`);
}

/**
 * The .docx of the document. The Word library and the picture encoder load here, on the click, as their own
 * chunks. The diagram goes in as a PNG when the document has a Diagram section that is switched on.
 */
export async function downloadDocx(doc: DocModel, diagramSvg: string | null): Promise<void> {
  const [{ renderDocx }, { svgToPng }] = await Promise.all([
    import('@/lib/reqdoc/render/docx'),
    import('@/lib/exportPng'),
  ]);
  const wantsPicture = doc.sections.some((s) => s.id === 'diagram' && s.enabled);
  const png =
    wantsPicture && diagramSvg
      ? new Uint8Array(await (await svgToPng(diagramSvg)).arrayBuffer())
      : undefined;
  downloadBlob(await renderDocx(doc, { diagramPng: png }), reqdocFileName(doc, 'docx'));
}

interface PackModeler {
  saveXML(options: { format: boolean }): Promise<{ xml?: string }>;
}

/**
 * The spec pack (.zip) of an SRS: the document as steps, plus the diagram and forms the forms zip already builds.
 * Throws when the diagram XML cannot be read or the document is not the SRS (the caller shows the error state).
 */
export async function downloadSpecPack(
  doc: DocModel,
  modeler: PackModeler,
  target: ExecutionTarget
): Promise<void> {
  const { xml } = await modeler.saveXML({ format: true });
  const bpmn = await embedStoredDecisions(await ensureEdgeWaypoints(xml ?? ''));
  const stored = loadForms().forms;
  const unpacked = unzipSync((await buildFormsZip(bpmn, stored, target, 'process.bpmn')).bytes);
  const forms: Record<string, string> = {};
  for (const [path, bytes] of Object.entries(unpacked))
    if (path.startsWith('forms/')) forms[path] = strFromU8(bytes);
  // Without an engine target nothing is linked, so the zip holds no form files: a form still belongs in the pack.
  for (const [taskId, form] of Object.entries(stored)) {
    const formId = formIdFor(taskId);
    const path = `forms/${formId}.form`;
    if (!forms[path]) forms[path] = `${JSON.stringify(toFormJs(form, formId, target).schema, null, 2)}\n`;
  }
  const files = buildSpecPack(doc, { bpmn: strFromU8(unpacked['process.bpmn']), forms });
  downloadBlob(
    new Blob([zipSync(files) as BlobPart], { type: 'application/zip' }),
    diagramFileName('zip').replace(/\.zip$/, '-spec.zip')
  );
}
