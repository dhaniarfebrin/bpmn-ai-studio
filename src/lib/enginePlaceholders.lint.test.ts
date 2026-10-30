import { describe, expect, it } from 'vitest';
import { buildDiagramXml } from '@/features/bpmn/canvasSync';
import { getTemplate, listTemplates } from '@/features/chat/templates';
import { errorsOf, validateBpmn } from '../../scripts/validate-bpmn.mjs';
import type { ExecutionTarget } from './bpmnModdle';
import { fillPlaceholders } from './enginePlaceholders';
import { withTarget } from './engineTarget';

// The typical generated diagram (every bundled template) written for an engine: after the
// placeholders it must lint clean against that engine's compatibility rules (camunda-compat), and
// the XSD and moddle parse must pass. Without them the same diagrams fail deploy checks.
const templates = listTemplates('en').map(({ id }) => id);

describe.each(['c7', 'c8'] as const satisfies readonly ExecutionTarget[])('placeholders on %s templates', (target) => {
  it.each(templates)('%s lints clean once filled', async (id) => {
    const graph = fillPlaceholders(withTarget(getTemplate(id, 'en'), target)).graph;
    const built = await buildDiagramXml(graph);
    const result = await validateBpmn(built.xml, { xsd: built.laidOut });
    expect(result.target).toBe(target);
    expect(errorsOf(result)).toEqual([]);
  });
});
