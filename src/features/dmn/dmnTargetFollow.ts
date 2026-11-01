import type { ExecutionTarget } from '@/lib/bpmnModdle';
import { loadDmn } from '@/lib/dmn/dmnStorage';
import { t } from '@/i18n';
import { listDecisions, type CatalogDecision } from './decisionCatalog';
import { useDmnStore } from './dmnStore';

/**
 * The decisions follow the engine of the diagram (plan 4.1): when the engine changes, the stored DMN is written for
 * the new one (platform attributes, the Camunda 7 history time to live) in the same move. This is the part of the
 * target change that touches decisions. The DMN stack (dmn-moddle) loads only when there are decisions to move.
 */

export interface DmnTargetPlan {
  /** The stored decisions, for the mapping a Camunda 7 link needs. */
  decisions: CatalogDecision[];
  /** The decisions hold engine settings that going to plain DMN would lose. */
  hasEngineData: boolean;
  /** The stored document written for the target. Rejects when it cannot be parsed. */
  convert: () => Promise<string>;
}

/** What moving the decisions to `target` involves, or null when the diagram has none stored. */
export async function planDmnForTarget(target: ExecutionTarget): Promise<DmnTargetPlan | null> {
  const record = loadDmn();
  if (!record) return null;
  const tools = await import('@/lib/dmn/dmnTarget');
  return {
    decisions: listDecisions(record.xml),
    hasEngineData: tools.dmnHasEngineData(record.xml),
    convert: () => tools.withDmnTarget(record.xml, target),
  };
}

/** Stores the converted document and tells the screens; says so when the write is refused. */
export function commitDmnTarget(xml: string, target: ExecutionTarget): boolean {
  const record = loadDmn();
  if (record && record.xml === xml && record.target === target) return true;
  const store = useDmnStore.getState();
  if (store.replaceXml(xml, target)) return true;
  store.setNotice({ tone: 'error', text: t('dmn.save.failed') });
  return false;
}

const ENGINE_LABEL = { none: 'target.none', c7: 'target.c7', c8: 'target.c8' } as const;

/** What an imported .bpmn did to the stored decisions: written for the file's engine, or left alone because that would lose settings. */
export type ImportedTargetNote = { kind: 'converted'; engine: ExecutionTarget } | { kind: 'kept'; engine: ExecutionTarget; was: ExecutionTarget };

/**
 * A .bpmn file brings its own engine, and the decisions stored for the diagram move with it, like the engine selector
 * moves them. Decisions with engine settings that the file's engine would lose (Camunda settings under plain BPMN, or
 * another engine's settings) are kept as they are, and the note says so. Null when there are no decisions or they
 * already match. Never rejects: a file that cannot be read leaves the decisions as they are, with the same note.
 */
export async function followImportedTarget(target: ExecutionTarget): Promise<ImportedTargetNote | null> {
  const record = loadDmn();
  if (!record || record.target === target) return null;
  const was = record.target;
  try {
    const tools = await import('@/lib/dmn/dmnTarget');
    if (was !== 'none' && tools.dmnHasEngineData(record.xml)) return { kind: 'kept', engine: target, was };
    const xml = await tools.withDmnTarget(record.xml, target);
    return commitDmnTarget(xml, target) ? { kind: 'converted', engine: target } : { kind: 'kept', engine: target, was };
  } catch {
    return { kind: 'kept', engine: target, was };
  }
}

/** The sentence for the chat. */
export function importedTargetText(note: ImportedTargetNote): string {
  return note.kind === 'converted'
    ? t('dmn.import.bpmnConverted', { engine: t(ENGINE_LABEL[note.engine]) })
    : t('dmn.import.bpmnKept', { engine: t(ENGINE_LABEL[note.engine]), was: t(ENGINE_LABEL[note.was]) });
}
