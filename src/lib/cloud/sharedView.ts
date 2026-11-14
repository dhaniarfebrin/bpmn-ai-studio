import { autoLayoutXml } from '../autoLayout';
import { decorate } from '../bpmnDecorate';
import { graphToXml } from '../graphToXml';
import { validateLayoutXml } from '../layoutValidate';
import { normalizeRichGraph } from '../richGraphNormalize';
import { richGraphToRenderGraph } from '../richGraphToRender';
import { validateGraphSemantics } from '../semanticValidate';
import { previewSharedDiagram } from '../workspace';
import type { ApiClient } from './apiClient';

export type SharedView =
  | { kind: 'ok'; name: string; xml: string }
  | { kind: 'notFound' }
  | { kind: 'rateLimited' }
  /** The document arrived but is not a diagram this app can draw. */
  | { kind: 'invalid' }
  | { kind: 'network' };

/**
 * Fetches a shared document and turns it into XML for a read-only viewer. The document is untrusted:
 * it goes through the import checks (`previewSharedDiagram`), normalization and the semantic checks,
 * and nothing is written to storage or to the app store.
 */
export async function loadSharedView(api: Pick<ApiClient, 'getSharedDiagram'>, token: string): Promise<SharedView> {
  let res;
  try {
    res = await api.getSharedDiagram(token);
  } catch {
    return { kind: 'network' };
  }
  if (res.kind !== 'ok') return res;
  try {
    const shared = previewSharedDiagram(res.shared.doc);
    if (!shared) return { kind: 'invalid' };
    const { graph } = normalizeRichGraph(shared.graph);
    if (validateGraphSemantics(graph).some((issue) => issue.severity === 'error')) return { kind: 'invalid' };
    const base = (await decorate(graphToXml(richGraphToRenderGraph(graph)), graph)).xml;
    // Same pipeline as the editor: laid out when the layout checks pass, else the renderer's grid.
    let xml = base;
    const layout = await autoLayoutXml(base);
    if (layout.ok && (await validateLayoutXml(layout.xml)).ok) xml = layout.xml;
    return { kind: 'ok', name: shared.name, xml };
  } catch {
    return { kind: 'invalid' };
  }
}
