import { downloadBlob } from '@/lib/download';
import type { DocModel } from '@/lib/reqdoc/model';
import { renderMarkdown } from '@/lib/reqdoc/render/markdown';
import { diagramFileName } from '@/lib/workspace';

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
