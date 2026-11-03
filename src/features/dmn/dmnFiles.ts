import type { ExecutionTarget } from '@/lib/bpmnModdle';
import { recordDiagnostic } from '@/lib/diagnostics';
import { downloadBlob } from '@/lib/download';
import {
  emptyDefinitions,
  parseDmn,
  serializeDmn,
  type DmnElement,
} from '@/lib/dmn/dmnModdle';
import { looksLikeDmnXml, MAX_DMN_XML_CHARS } from '@/lib/dmn/dmnRecord';
import { clearDmn, loadDmn, pushDmnSnapshot, saveDmn, undoToDmnSnapshot } from '@/lib/dmn/dmnStorage';
import { applyDmnTarget, detectDmnTarget, withDmnTarget } from '@/lib/dmn/dmnTarget';
import { diagramFileName, getActiveDiagramName } from '@/lib/workspace';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n';
import { idsInXml } from './decisionUsage';
import { countDecisions, currentDmnTarget, useDmnStore, type PendingDmnImport } from './dmnStore';

/**
 * The file and document actions of the Decisions workspace that need dmn-moddle: import (D4: replace with
 * confirm), export, a new decision table and "Undo AI change". Loaded on first use, never with the top bar.
 */

const ENGINE_LABEL = { none: 'target.none', c7: 'target.c7', c8: 'target.c8' } as const;

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

function fail(text: string, body?: string) {
  useDmnStore.getState().setNotice({ tone: 'error', text, body });
}

// ---- import -----------------------------------------------------------------------------------

/** Reads a `.dmn` file and imports it; see `importDmnText`. */
export async function importDmnFile(file: File): Promise<void> {
  let text: string;
  try {
    text = await file.text();
  } catch (err) {
    fail(t('dmn.import.unreadable'), messageOf(err));
    return;
  }
  await importDmnText(text, file.name);
}

/**
 * The target the imported decisions get: the process wins, then the decisions already stored, then what the
 * file says about itself. A file for another engine is converted to this one, never the reverse.
 */
function importTarget(text: string): { target: ExecutionTarget; detected: ExecutionTarget } {
  const detected = detectDmnTarget(text);
  const target = useAppStore.getState().richGraph?.target ?? loadDmn()?.target ?? detected;
  return { target, detected };
}

async function prepareImport(text: string, fileName: string): Promise<PendingDmnImport> {
  const { target, detected } = importTarget(text);
  const parsed = await parseDmn(text, target);
  const xml = await serializeDmn(applyDmnTarget(parsed.definitions, target));
  const warnings = [...parsed.warnings];
  if (parsed.migrated) warnings.unshift(t('dmn.import.migrated'));
  if (detected !== 'none' && detected !== target) {
    warnings.unshift(
      t('dmn.import.foreign', { file: t(ENGINE_LABEL[detected]), engine: t(ENGINE_LABEL[target]) }),
    );
  }
  return {
    fileName,
    xml,
    target,
    incoming: countDecisions(xml),
    current: countDecisions(loadDmn()?.xml),
    warnings,
  };
}

function commitImport(pending: PendingDmnImport): boolean {
  const store = useDmnStore.getState();
  if (!store.replaceXml(pending.xml, pending.target)) {
    fail(t('dmn.import.notSaved'));
    return false;
  }
  store.setNotice({
    tone: pending.warnings.length > 0 ? 'warning' : 'success',
    text: t(pending.incoming === 1 ? 'dmn.import.done.one' : 'dmn.import.done', { n: pending.incoming }),
    body: pending.warnings.slice(0, 2).join(' '),
  });
  store.openWorkspace();
  return true;
}

/**
 * Imports DMN text as the decisions of this diagram. Migrates DMN 1.1 and 1.2 to 1.3. When the diagram already
 * has decisions, nothing is stored until the user confirms (the host shows the dialog from `pendingImport`).
 */
export async function importDmnText(text: string, fileName: string): Promise<void> {
  if (text.length > MAX_DMN_XML_CHARS) return fail(t('dmn.import.tooLarge'));
  if (!looksLikeDmnXml(text)) return fail(t('dmn.import.notDmn'));
  let pending: PendingDmnImport;
  try {
    pending = await prepareImport(text, fileName);
  } catch (err) {
    return fail(t('dmn.import.unreadable'), messageOf(err));
  }
  // Pending edits of the open editor count as "has decisions" too.
  await useDmnStore.getState().api?.flush();
  if (loadDmn() !== null) {
    useDmnStore.getState().setPendingImport({ ...pending, current: countDecisions(loadDmn()?.xml) });
    return;
  }
  commitImport(pending);
}

/** The answer "Replace" to the confirm. */
export function confirmPendingImport(): void {
  const store = useDmnStore.getState();
  const pending = store.pendingImport;
  store.setPendingImport(null);
  if (pending) commitImport(pending);
}

// ---- export -----------------------------------------------------------------------------------

/** Downloads the decisions as `.dmn`, written for the engine of the diagram (C7 gets its history time to live). */
export async function exportDmn(): Promise<void> {
  const store = useDmnStore.getState();
  await store.api?.flush();
  const record = loadDmn();
  if (!record) return;
  try {
    const xml = await withDmnTarget(record.xml, currentDmnTarget());
    downloadBlob(new Blob([xml], { type: 'application/xml' }), diagramFileName('dmn'));
  } catch (err) {
    recordDiagnostic('error', 'DMN export failed', messageOf(err));
    fail(t('dmn.export.failed'), messageOf(err));
  }
}

// ---- a new decision table ---------------------------------------------------------------------

const DECISION_SIZE = { width: 180, height: 80 };
const SHAPE_GAP = 60;

function freshId(prefix: string, taken: Set<string>): string {
  for (;;) {
    const id = `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
    if (!taken.has(id)) {
      taken.add(id);
      return id;
    }
  }
}

const idsOfTree = (xml: string | null) => (xml ? idsInXml(xml) : new Set<string>());

type Shape = DmnElement & { bounds?: { x: number; y: number; width: number; height: number } };

/**
 * Adds a decision table (one input, one output, one empty rule) named `name` to the tree, and a diagram shape for
 * it when the document has a diagram: right of the shapes that are there, never moving one. Returns the new id.
 * Mutates `definitions`; ids come from the same set as the document's, so none repeats.
 */
export function addDecisionTable(definitions: DmnElement, name: string, taken: Set<string>): string {
  const model = definitions.$model;
  const create = (type: string, attrs: Record<string, unknown> = {}) => model.create(type, attrs) as DmnElement;
  const decisionId = freshId('Decision', taken);
  const text = (type: string) => create(type, { id: freshId(type.split(':')[1], taken), text: '' });
  const table = create('dmn:DecisionTable', {
    id: freshId('DecisionTable', taken),
    input: [
      create('dmn:InputClause', {
        id: freshId('Input', taken),
        inputExpression: create('dmn:LiteralExpression', {
          id: freshId('InputExpression', taken),
          typeRef: 'string',
          text: '',
        }),
      }),
    ],
    output: [create('dmn:OutputClause', { id: freshId('Output', taken), typeRef: 'string' })],
    rule: [
      create('dmn:DecisionRule', {
        id: freshId('Rule', taken),
        inputEntry: [text('dmn:UnaryTests')],
        outputEntry: [text('dmn:LiteralExpression')],
      }),
    ],
  });
  const decision = create('dmn:Decision', { id: decisionId, name, decisionLogic: table });
  table.$parent = decision;
  decision.$parent = definitions;
  (definitions.get('drgElement') as DmnElement[]).push(decision);

  const diagram = (definitions.dmnDI as { diagrams?: { diagramElements?: DmnElement[] }[] } | undefined)?.diagrams?.[0];
  if (diagram) {
    const shapes = (diagram.diagramElements ?? []).filter((el): el is Shape => el.$type === 'dmndi:DMNShape');
    const boxes = shapes.map((shape) => shape.bounds).filter((b): b is NonNullable<Shape['bounds']> => !!b);
    const x = boxes.length > 0 ? Math.max(...boxes.map((b) => b.x + b.width)) + SHAPE_GAP : 150;
    const y = boxes.length > 0 ? Math.min(...boxes.map((b) => b.y)) : 100;
    const shape = create('dmndi:DMNShape', {
      id: freshId('DMNShape', taken),
      dmnElementRef: decision,
      bounds: create('dc:Bounds', { x, y, ...DECISION_SIZE }),
    });
    (diagram.diagramElements ??= []).push(shape);
  }
  return decisionId;
}

/**
 * Adds a decision table to the decisions of the diagram (or starts them), named `options.name` when given, and opens
 * it unless `options.open` is false. Returns the id of the new decision, or null when it could not be added.
 */
export async function newDecisionTable(options: { name?: string; open?: boolean } = {}): Promise<string | null> {
  const store = useDmnStore.getState();
  await store.api?.flush();
  const record = loadDmn();
  const target = currentDmnTarget();
  try {
    const definitions = record
      ? (await parseDmn(record.xml, target)).definitions
      : emptyDefinitions(target, getActiveDiagramName());
    const name = options.name?.trim() || t('dmn.newDecision.name', { n: countDecisions(record?.xml) + 1 });
    const id = addDecisionTable(definitions, name, idsOfTree(record?.xml ?? null));
    const xml = await serializeDmn(applyDmnTarget(definitions, target));
    if (!store.replaceXml(xml, target, id)) {
      fail(t('dmn.save.failed'));
      return null;
    }
    if (options.open !== false) store.openWorkspace();
    return id;
  } catch (err) {
    recordDiagnostic('error', 'New decision table failed', messageOf(err));
    fail(t('dmn.newDecision.failed'), messageOf(err));
    return null;
  }
}

// ---- undo AI change ---------------------------------------------------------------------------

/** Puts the decisions back as they were before the last AI change, written for the current engine. */
export async function undoAiChange(): Promise<void> {
  const store = useDmnStore.getState();
  await store.api?.flush();
  const xml = undoToDmnSnapshot();
  if (!xml) {
    store.reload();
    return;
  }
  const target = currentDmnTarget();
  try {
    const fixed = await withDmnTarget(xml, target);
    if (fixed !== xml) saveDmn(fixed, target);
  } catch {
    // The snapshot was a document the app wrote: keep it as it is.
  }
  store.reload();
  useDmnStore.setState((state) => ({ revision: state.revision + 1, focusId: null }));
}

// ---- delete all ---------------------------------------------------------------------------------

/** Removes every decision. The document is kept as a snapshot first, so `undoAiChange` brings it back. */
export async function deleteAllDecisions(): Promise<void> {
  const store = useDmnStore.getState();
  await store.api?.flush();
  pushDmnSnapshot('delete');
  clearDmn();
  store.reload();
  useDmnStore.setState((state) => ({ revision: state.revision + 1, focusId: null, changedRules: [], loadError: null }));
}
