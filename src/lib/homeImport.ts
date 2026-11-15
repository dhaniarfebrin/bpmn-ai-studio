import { extractDecisions } from './dmn/dmnEmbed';
import { BpmnImportError, importBpmnXml } from './bpmnImport';
import { applyRemoteDiagram, importWorkspace } from './workspace';
import { t } from '../i18n';

/**
 * Adds the diagrams of one file from the Home page: a `.json` backup through importWorkspace, a `.bpmn`/`.xml`
 * file through the pure BPMN import (layout is drawn when the diagram is first opened). `skipped` counts
 * backup entries or BPMN elements that could not be taken over. Throws a readable message when nothing imports.
 */
export async function importFileToDiagram(fileName: string, text: string): Promise<{ imported: number; skipped: number }> {
  if (/\.json$/i.test(fileName)) return importWorkspace(text);
  let result;
  try {
    result = await importBpmnXml(text, fileName);
  } catch (err) {
    const details = err instanceof BpmnImportError ? err.issues.join('; ') : err instanceof Error ? err.message : String(err);
    throw new Error(t('errors.importFailed', { details }), { cause: err });
  }
  const xml = extractDecisions(text);
  const name = fileName.replace(/\.(bpmn|xml)$/i, '').trim() || result.graph.process.name;
  const entry = applyRemoteDiagram({ name, richGraph: result.graph, dmn: xml ? { version: 1, xml } : undefined });
  if (!entry) throw new Error(t('workspace.nothingImported'));
  return { imported: 1, skipped: result.skipped.length };
}
