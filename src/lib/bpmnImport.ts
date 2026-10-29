import { BpmnModdle } from 'bpmn-moddle';
import { RichGraph } from './richGraphSchema';
import type { RichGraph as RichGraphType } from './richGraphSchema';
import { createImportContext } from './bpmnImport/context';
import { BpmnImportError } from './bpmnImport/errors';
import { buildFlows } from './bpmnImport/flows';
import { parseLanes, resolveLaneMembership } from './bpmnImport/lanes';
import { applyGroups, collectDeclarations } from './bpmnImport/nodes';
import { parseScopes, resolveScopes } from './bpmnImport/scopes';
import { basename, list, text, type ModdleElement } from './bpmnImport/xml';
import type { BpmnImportResult } from './bpmnImport/errors';

export { BpmnImportError };
export type { BpmnImportResult };

/**
 * Reads the supported semantic subset of a BPMN 2.0 file into RichGraph.
 * DI is intentionally ignored: placement is recomputed by the layout stage.
 * Unsupported elements are reported in `skipped` instead of failing the
 * import; structural conflicts that are not caused by them are still rejected.
 */
export async function importBpmnXml(
  xml: string,
  fileName = 'diagram.bpmn',
): Promise<BpmnImportResult> {
  const ctx = createImportContext();

  let root: ModdleElement;
  try {
    const moddle = new BpmnModdle();
    const parsed = await moddle.fromXML(xml);
    root = parsed.rootElement;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new BpmnImportError([`not valid BPMN XML: ${message}`]);
  }

  const rootElements = list(root, 'rootElements');
  const collaboration = resolveScopes(ctx, rootElements);
  collectDeclarations(ctx, rootElements);

  parseLanes(ctx);
  parseScopes(ctx, collaboration);
  resolveLaneMembership(ctx);
  applyGroups(ctx);
  buildFlows(ctx);

  const { issues, warnings, skipped, scopes, pools, lanes, elements, flows } = ctx;
  if (issues.length > 0) throw new BpmnImportError(issues);

  // Black boxes only: no process in the file, so the graph's process is a placeholder.
  const primaryProcess = scopes[0]?.process;
  const poolName = scopes[0]?.pool?.name;
  let processId = primaryProcess?.id ?? 'Process_1';
  if (!primaryProcess) {
    const taken = new Set([...pools.map((pool) => pool.id), ...flows.map((flow) => flow.id)]);
    for (let n = 2; taken.has(processId); n += 1) processId = `Process_${n}`;
  }
  const graph: RichGraphType = {
    version: 1,
    description: `Imported ${basename(fileName)}.`,
    meta: {
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      originalPrompt: `Imported BPMN file ${basename(fileName)}`,
      editHistory: [],
    },
    process: {
      id: processId,
      name:
        (primaryProcess && text(primaryProcess, 'name')) ||
        poolName ||
        basename(fileName).replace(/\.bpmn$/i, ''),
      kind: pools.length > 0 ? 'collaboration' : 'process',
    },
    ...(pools.length > 0 ? { pools } : {}),
    ...(lanes.length > 0 ? { lanes } : {}),
    elements,
    flows,
  };

  try {
    return { graph: RichGraph.parse(graph), warnings, skipped };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new BpmnImportError([`internal graph validation failed: ${message}`]);
  }
}
