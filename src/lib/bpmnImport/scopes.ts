import { BpmnImportError } from './errors';
import type { RichGraphPool } from '../richGraphSchema';
import type { ImportContext } from './context';
import { documentationOf } from './documentation';
import { parseArtifacts, parseFlow, parseScope } from './nodes';
import { list, refId, text, type ModdleElement } from './xml';

/**
 * What of a process's `documentation` stays in its `ext`: the first process's becomes the graph
 * process's `description` when it is plain text, every other one's always stays.
 */
export function processKeep(process: ModdleElement, first: boolean): string[] {
  return first ? documentationOf(process).keep : ['documentation'];
}

/**
 * Resolves the collaboration, its participants and the process scopes to read.
 * Returns the collaboration (if any); pools and scopes are appended to `ctx`.
 */
export function resolveScopes(
  ctx: ImportContext,
  rootElements: ModdleElement[],
): ModdleElement | undefined {
  const { issues, fail, pools, scopes } = ctx;
  const processes = rootElements.filter((element) => element.$type === 'bpmn:Process');
  const collaborations = rootElements.filter((element) => element.$type === 'bpmn:Collaboration');

  if (collaborations.length > 1) {
    fail(`multiple collaborations are not supported (${collaborations.length})`);
  }

  const collaboration = collaborations[0];
  const participants = collaboration ? list(collaboration, 'participants') : [];
  // No process at all is fine for a collaboration of black boxes only (nothing but participants
  // without processRef): the graph then has pools and message flows, no elements.
  const blackBoxesOnly =
    processes.length === 0 &&
    participants.length > 0 &&
    participants.every((participant) => !refId(participant, 'processRef'));
  if (processes.length === 0 && !blackBoxesOnly) {
    throw new BpmnImportError(['no bpmn:process found']);
  }
  const processById = new Map(processes.map((process) => [process.id, process] as const));

  if (participants.length === 0 && processes.length > 1) {
    fail(`multiple processes require a collaboration with participants (${processes.length})`);
  }
  if (participants.length > 0 && !collaboration) {
    fail('participants found without a collaboration');
  }

  const usedProcessIds = new Set<string>();

  if (participants.length > 0) {
    for (const participant of participants) {
      const processId = refId(participant, 'processRef');
      if (!processId) {
        // No process: a black-box pool (an empty pool, or a party whose steps are unknown).
        const { description, keep } = documentationOf(participant);
        const ext = ctx.residual.of(participant, undefined, keep);
        pools.push({
          id: participant.id ?? `Pool_${pools.length + 1}`,
          name: text(participant, 'name') ?? '',
          blackBox: true,
          ...(description === undefined ? {} : { description }),
          ...(ext ? { ext } : {}),
        });
        continue;
      }
      const process = processById.get(processId);
      if (!process) {
        fail(`participant ${participant.id ?? '?'} references missing process ${processId}`);
        continue;
      }
      if (usedProcessIds.has(processId)) {
        fail(`process ${processId} is referenced by more than one participant`);
        continue;
      }
      usedProcessIds.add(processId);
      const { description, keep } = documentationOf(participant);
      const ext = ctx.residual.of(participant, undefined, keep);
      const processExt = ctx.residual.of(process, undefined, processKeep(process, scopes.length === 0));
      const pool: RichGraphPool = {
        id: participant.id ?? `Pool_${processId}`,
        name: text(participant, 'name') ?? text(process, 'name') ?? '',
        processId,
        ...(description === undefined ? {} : { description }),
        ...(ext ? { ext } : {}),
        ...(processExt ? { processExt } : {}),
      };
      pools.push(pool);
      scopes.push({ process, pool, poolId: pool.id, firstLaneId: undefined });
    }
    for (const process of processes) {
      if (process.id && !usedProcessIds.has(process.id)) {
        fail(`process ${process.id} is not referenced by a participant`);
      }
    }
  } else {
    const process = processes[0];
    scopes.push({ process, pool: undefined, poolId: undefined, firstLaneId: undefined });
  }

  if (scopes.length === 0 && !blackBoxesOnly) {
    throw new BpmnImportError(issues.length > 0 ? issues : ['no process could be resolved']);
  }
  return collaboration;
}

/** Reads every process scope, then the collaboration's artifacts and message flows. */
export function parseScopes(ctx: ImportContext, collaboration: ModdleElement | undefined) {
  const { scopes } = ctx;
  for (const scope of scopes) {
    parseScope(ctx, list(scope.process, 'flowElements'), scope, undefined, scope.firstLaneId);
    parseArtifacts(ctx, scope.process, scope, undefined);
  }

  if (collaboration) {
    if (scopes[0]) {
      parseArtifacts(ctx, collaboration, scopes[0], undefined);
    } else {
      // Black boxes only: no process to hold an annotation, a group or a data object.
      for (const raw of list(collaboration, 'artifacts')) {
        ctx.skip(raw, 'a diagram of black boxes has no process to hold it', ctx.skippedIds);
      }
    }
    for (const raw of list(collaboration, 'messageFlows')) {
      parseFlow(ctx, raw, 'message');
    }
  }
}
