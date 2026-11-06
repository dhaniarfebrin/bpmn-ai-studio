import { recordDiagnostic } from '@/lib/diagnostics';
import { ensureEdgeWaypoints } from '@/lib/diGuard';
import { downloadBlob } from '@/lib/download';
import { diagramFileName } from '@/lib/workspace';
import { svgToPng } from '@/lib/exportPng';
import { embedStoredDecisions } from '@/features/dmn/embedStoredDecisions';

// The slice of the bpmn-js modeler the exports use.
interface ExportModeler {
  saveXML(options: { format: boolean }): Promise<{ xml?: string }>;
  saveSVG(options: { format: boolean }): Promise<{ svg?: string }>;
}

export async function exportBpmn(modeler: ExportModeler) {
  try {
    const { xml } = await modeler.saveXML({ format: true });
    downloadBlob(
      new Blob([await embedStoredDecisions(await ensureEdgeWaypoints(xml ?? ''))], { type: 'application/xml' }),
      diagramFileName('bpmn')
    );
  } catch (err: unknown) {
    console.error('Failed to export BPMN:', err);
    recordDiagnostic(
      'error',
      'BPMN export failed',
      err instanceof Error ? err.message : String(err),
    );
  }
}

export async function exportSvg(modeler: ExportModeler) {
  try {
    const { svg } = await modeler.saveSVG({ format: true });
    downloadBlob(
      new Blob([svg ?? ''], { type: 'image/svg+xml' }),
      diagramFileName('svg')
    );
  } catch (err: unknown) {
    console.error('Failed to export SVG:', err);
  }
}

export async function exportPng(modeler: ExportModeler) {
  try {
    const { svg } = await modeler.saveSVG({ format: true });
    downloadBlob(await svgToPng(svg ?? ''), diagramFileName('png'));
  } catch (err: unknown) {
    console.error('Failed to export PNG:', err);
    recordDiagnostic(
      'error',
      'PNG export failed',
      err instanceof Error ? err.message : String(err),
    );
  }
}
