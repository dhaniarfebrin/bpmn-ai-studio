import { hasNewerKey, DMN_KEY_V1 } from '../storageSchema';
import type { StoragePort } from '../storagePort';
import type { ExecutionTarget } from '../bpmnModdle';

/**
 * Pure read/serialize of the DMN record of one diagram (`bpmn-studio.dmn.v1[@diagramId]`). No workspace
 * import, so workspace.ts can use it for backups without an import cycle (same split as formRecord.ts).
 *
 * Record: `{ version: 1, savedAt, xml, target }`. `xml` is the DMN document; `target` is the engine target
 * the record was last written for. It is stored here because a diagram with decisions and no process
 * has no graph to carry it (the boot step reads it to restore the engine target).
 */
export const DMN_RECORD_VERSION = 1;

// D7: no IndexedDB yet, so the localStorage budget is guarded by size caps instead.
/** Chars of one stored or imported DMN document; a larger one is refused. */
export const MAX_DMN_XML_CHARS = 2_000_000;
/** Chars of all snapshots of one diagram together; the oldest go first. */
export const MAX_DMN_SNAPSHOT_CHARS = 2_000_000;

export type DmnRecord = { xml: string; target: ExecutionTarget; savedAt: string };
export type DmnRead = {
  record: DmnRecord | null;
  /** The record is from a newer build: show nothing, write nothing. */
  newer: boolean;
};

export const isExecutionTarget = (v: unknown): v is ExecutionTarget => v === 'none' || v === 'c7' || v === 'c8';

/** A cheap shape check, not a parse: the root element of a DMN document is `definitions`. */
export const looksLikeDmnXml = (xml: unknown): xml is string =>
  typeof xml === 'string' && /<([\w.-]+:)?definitions[\s>]/.test(xml);

export function readDmnRecord(port: StoragePort, scopedKey: string): DmnRead {
  const none: DmnRead = { record: null, newer: false };
  if (hasNewerKey(port, DMN_KEY_V1, scopedKey)) return { ...none, newer: true };
  const raw = port.get(scopedKey);
  if (!raw) return none;
  try {
    const parsed = JSON.parse(raw) as { version?: unknown; savedAt?: unknown; xml?: unknown; target?: unknown };
    if (typeof parsed.version === 'number' && parsed.version > DMN_RECORD_VERSION) return { ...none, newer: true };
    if (parsed.version !== DMN_RECORD_VERSION) return none;
    if (typeof parsed.xml !== 'string' || !parsed.xml || !isExecutionTarget(parsed.target)) return none;
    return {
      record: { xml: parsed.xml, target: parsed.target, savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '' },
      newer: false,
    };
  } catch {
    return none;
  }
}

export function serializeDmnRecord(xml: string, target: ExecutionTarget, savedAt: string): string {
  return JSON.stringify({ version: DMN_RECORD_VERSION, savedAt, xml, target });
}
