import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getTemplate, listTemplates } from '../../features/chat/templates';
import { autoLayoutXml } from '../autoLayout';
import { decorate } from '../bpmnDecorate';
import { importBpmnXml } from '../bpmnImport';
import { graphToXml } from '../graphToXml';
import { validateLayoutXml } from '../layoutValidate';
import { normalizeRichGraph } from '../richGraphNormalize';
import { RichGraph } from '../richGraphSchema';
import { richGraphToRenderGraph } from '../richGraphToRender';
import { validateGraphSemantics } from '../semanticValidate';
import { corpusGraph } from './layoutCorpus';

export interface CorpusCase {
  name: string;
  graph: RichGraph;
}

export const RANDOM_SEEDS = 200;
// Seeds past RANDOM_SEEDS that once showed a hard defect in a 1500-seed sweep.
const PINNED_SEEDS = [320, 897, 1076, 1133, 1235];

// Every graph the layout corpus covers: templates (EN and ID), fixtures that import, the
// hand-built audit diagrams (loops, subprocesses, pools with message flows, ...), the eval bases
// and the seeded random graphs.
export async function corpusCases(root: string, seeds = RANDOM_SEEDS): Promise<CorpusCase[]> {
  const cases: CorpusCase[] = [];
  for (const locale of ['en', 'id'] as const) {
    for (const { id } of listTemplates(locale)) cases.push({ name: `template ${id} ${locale}`, graph: getTemplate(id, locale) });
  }
  const fixtures = join(root, 'src/lib/fixtures');
  for (const file of readdirSync(fixtures).filter((f) => f.endsWith('.bpmn')).sort()) {
    try {
      const { graph } = await importBpmnXml(readFileSync(join(fixtures, file), 'utf8'), file);
      cases.push({ name: `fixture ${file}`, graph });
    } catch {
      // Not every fixture is a supported import (that is what some of them test).
    }
  }
  const hand = JSON.parse(readFileSync(join(fixtures, 'layout-corpus.json'), 'utf8')) as Record<string, unknown>;
  for (const [key, graph] of Object.entries(hand)) cases.push({ name: `hand ${key}`, graph: RichGraph.parse(graph) });
  const bases = JSON.parse(readFileSync(join(root, 'eval/bases.json'), 'utf8')) as Record<string, unknown>;
  for (const [key, graph] of Object.entries(bases)) cases.push({ name: `base ${key}`, graph: RichGraph.parse(graph) });
  for (let seed = 1; seed <= seeds; seed++) cases.push({ name: `seed ${seed}`, graph: corpusGraph(seed) });
  for (const seed of PINNED_SEEDS.filter((s) => s > seeds)) cases.push({ name: `seed ${seed}`, graph: corpusGraph(seed) });
  return cases;
}

// The app's render pipeline without the canvas: normalize, render graph, XML, engine data (decorate,
// which hands back the XML untouched for a graph without any), auto-layout (library, pool order, polish). `laidOut` is false where the app would fall back to the grid.
export async function renderCase(graph: RichGraph): Promise<{ xml: string; laidOut: boolean; semanticErrors: number }> {
  const { graph: normalized } = normalizeRichGraph(graph);
  const semanticErrors = validateGraphSemantics(normalized).filter((i) => i.severity === 'error').length;
  const { xml: base } = await decorate(graphToXml(richGraphToRenderGraph(normalized)), normalized);
  const layout = await autoLayoutXml(base);
  if (!layout.ok) return { xml: base, laidOut: false, semanticErrors };
  return { xml: layout.xml, laidOut: (await validateLayoutXml(layout.xml)).ok, semanticErrors };
}
