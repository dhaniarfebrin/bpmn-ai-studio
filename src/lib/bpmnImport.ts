import { createModdle, detectTarget } from './bpmnModdle';
import { withoutDecisions } from './dmn/dmnEmbed';
import { RichGraph } from './richGraphSchema';
import type { RichGraph as RichGraphType } from './richGraphSchema';
import { createImportContext } from './bpmnImport/context';
import { documentationOf } from './bpmnImport/documentation';
import { BpmnImportError } from './bpmnImport/errors';
import { buildFlows } from './bpmnImport/flows';
import { parseLanes, resolveLaneMembership } from './bpmnImport/lanes';
import { applyGroups, collectDeclarations } from './bpmnImport/nodes';
import { createResiduals, type Residuals } from './bpmnImport/residual';
import { parseRoots } from './bpmnImport/roots';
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
  xml = withoutDecisions(xml);
  const target = detectTarget(xml);
  let root: ModdleElement;
  let residual: Residuals;
  let parseWarnings: unknown[];
  try {
    const moddle = createModdle(target);
    const parsed = await moddle.fromXML(xml);
    root = parsed.rootElement;
    parseWarnings = parsed.warnings ?? [];
    residual = await createResiduals(moddle, root);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new BpmnImportError([`not valid BPMN XML: ${message}`]);
  }

  const ctx = createImportContext(residual);
  const rootElements = list(root, 'rootElements');
  const collaboration = resolveScopes(ctx, rootElements);
  collectDeclarations(ctx, rootElements);
  parseRoots(ctx, rootElements);

  parseLanes(ctx);
  parseScopes(ctx, collaboration);
  resolveLaneMembership(ctx);
  applyGroups(ctx);
  buildFlows(ctx);

  const { issues, warnings, skipped, skippedNames, scopes, pools, lanes, elements, flows } = ctx;
  // Content moddle could not type inside a typed element is dropped by the parser.
  for (const warning of parseWarnings) {
    const message = (warning as { message?: unknown }).message;
    const match = typeof message === 'string' ? /^unparsable content (<[^>]*>)(?:[\s\S]*?line: (\d+))?/.exec(message) : null;
    if (!match) continue;
    const line = match[2] ? ` (line ${match[2]})` : '';
    // The element itself is read; only an attribute whose prefix the file never declares is lost.
    const prefix = /nested error: missing namespace for prefix <([^>]*)>/.exec(message as string)?.[1];
    skipped.push(
      prefix
        ? `${match[1]} attribute skipped: its prefix "${prefix}" has no namespace declaration, the element is kept${line}`
        : `${match[1]} skipped: unknown content inside a typed element${line}`,
    );
  }
  // Properties of bpmn:definitions that have no slot in RichGraph.
  for (const key of ['imports', 'relationships', 'extensions', 'extensionElements']) {
    const value = root[key];
    if (value !== undefined && (!Array.isArray(value) || value.length > 0)) {
      skipped.push(`${root.$type} ${root.id ?? '?'} skipped: ${key} is not preserved`);
    }
  }
  if (issues.length > 0) throw new BpmnImportError(issues);

  // Black boxes only: no process in the file, so the graph's process is a placeholder.
  const primaryProcess = scopes[0]?.process;
  const poolName = scopes[0]?.pool?.name;
  let processId = primaryProcess?.id ?? 'Process_1';
  if (!primaryProcess) {
    const taken = new Set([...pools.map((pool) => pool.id), ...flows.map((flow) => flow.id)]);
    for (let n = 2; taken.has(processId); n += 1) processId = `Process_${n}`;
  }
  // The collaboration's data has its own slot. The process's data sits on `process` only while the
  // graph has no pool; with pools each process's data is on its pool (`processExt`).
  const collaborationExt = collaboration ? residual.of(collaboration) : undefined;
  // The first process's documentation is the graph process's `description`; if it is not plain text it stays in ext.
  const processDoc = primaryProcess ? documentationOf(primaryProcess) : undefined;
  const processExt =
    pools.length === 0 && primaryProcess ? residual.of(primaryProcess, undefined, processDoc?.keep) : undefined;
  const definitions = residual.definitions(rootElements, (message) => skipped.push(message));
  const docAttrs = residual.docAttrs(root);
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
      ...(processDoc?.description === undefined ? {} : { description: processDoc.description }),
      ...(pools.length === 0 && primaryProcess?.id ? { processId: primaryProcess.id } : {}),
      ...(processExt ? { ext: processExt } : {}),
    },
    ...(pools.length > 0 ? { pools } : {}),
    ...(lanes.length > 0 ? { lanes } : {}),
    elements,
    flows,
    ...ctx.roots,
    ...(collaborationExt ? { collaborationExt } : {}),
    ...(definitions ? { definitions } : {}),
    ...(docAttrs ? { docAttrs } : {}),
    ...(target !== 'none' ? { target } : {}),
  };

  try {
    return { graph: RichGraph.parse(graph), warnings, skipped, skippedNames: Object.fromEntries(skippedNames) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new BpmnImportError([`internal graph validation failed: ${message}`]);
  }
}
