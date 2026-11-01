import { getStoragePort, type StoragePort } from '../storagePort';
import { FORMS_KEY_V1, FORM_SNAPSHOT_KEY_V1, hasNewerKey } from '../storageSchema';
import { isTabStale, scopedKey, touchDiagram } from '../workspace';
import {
  emptyForms,
  formsFromParts,
  readFormsRecord,
  serializeFormsRecord,
  type FormsState,
} from './formRecord';
import type { FormSpec } from './formSpec';

/**
 * Forms of the open diagram, stored apart from the graph (`bpmn-studio.forms.v1@<diagramId>`), keyed by
 * User Task id. reconcileCanvas rebuilds the RichGraph from XML, so a form kept inside it could vanish
 * on any rebuild; a sidecar no graph path touches cannot.
 *
 * A form whose task is gone is an orphan: it stays stored and is not shown. A new task with no form
 * and the same normalized name as exactly one orphan takes the form over (`reconcileForms`).
 */

export type UserTaskRef = { id: string; name: string };
export type Reattached = { from: string; to: string; name: string };
export type ReconcileResult = {
  /** Forms moved to a task that kept the name but got a new id: show a notice. */
  reattached: Reattached[];
  /** Task ids of forms with no task; they stay stored. */
  orphans: string[];
};

export type { FormsState } from './formRecord';

const MAX_SNAPSHOTS = 5;

const formsKey = () => scopedKey(FORMS_KEY_V1);
const snapshotKey = () => scopedKey(FORM_SNAPSHOT_KEY_V1);

/** A newer build owns the forms of this diagram: this build neither shows nor writes them. */
export function isFormsWriteBlocked(): boolean {
  const port = getStoragePort();
  return !!port && readFormsRecord(port, formsKey()).newer;
}

export function loadForms(): FormsState {
  const port = getStoragePort();
  if (!port) return emptyForms();
  const { forms, names, kept } = readFormsRecord(port, formsKey());
  return { forms, names, kept };
}

function canWrite(port: StoragePort | null): port is StoragePort {
  return !!port && !isTabStale() && !readFormsRecord(port, formsKey()).newer;
}

/** Persists the state and counts as an edit of the diagram. False when refused (quota, stale tab, newer build). */
function writeState(state: FormsState): boolean {
  const port = getStoragePort();
  if (!canWrite(port)) return false;
  try {
    port.set(formsKey(), serializeFormsRecord(state, new Date().toISOString()));
  } catch {
    return false;
  }
  touchDiagram();
  return true;
}

export function saveForm(form: FormSpec, taskName?: string): boolean {
  const state = loadForms();
  const names = { ...state.names };
  if (taskName !== undefined) names[form.taskId] = taskName;
  return writeState({ ...state, forms: { ...state.forms, [form.taskId]: form }, names });
}

/** Writes several forms at once (an AI result). Replaces forms of the same task id. */
export function saveManyForms(forms: FormSpec[], names: Record<string, string> = {}): boolean {
  const state = loadForms();
  const next = { ...state.forms };
  for (const form of forms) next[form.taskId] = form;
  return writeState({ ...state, forms: next, names: { ...state.names, ...names } });
}

export function removeForm(taskId: string): boolean {
  const state = loadForms();
  if (!(taskId in state.forms)) return true;
  const { [taskId]: _gone, ...forms } = state.forms;
  const { [taskId]: _name, ...names } = state.names;
  void _gone;
  void _name;
  return writeState({ ...state, forms, names });
}

export function clearForms(): void {
  const port = getStoragePort();
  if (!canWrite(port)) return;
  port.remove(formsKey());
}

/** Case, accents and spacing do not make two task names different. */
export function normalizeTaskName(name: string): string {
  return name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

type Plan = { attach: Reattached[]; names: Record<string, string>; orphans: string[] };

/**
 * Pure plan for the current User Tasks. An orphan moves to a task only when both the orphan and the
 * task are the only ones with that normalized name (an ambiguous match is left alone) and the task
 * has no form yet.
 */
export function planReconcile(
  forms: Record<string, FormSpec>,
  names: Record<string, string>,
  tasks: UserTaskRef[]
): Plan {
  const taskIds = new Set(tasks.map((t) => t.id));
  const orphanIds = Object.keys(forms).filter((id) => !taskIds.has(id));
  const bare = tasks.filter((t) => !(t.id in forms));
  const byName = (items: { name: string }[]) => {
    const map = new Map<string, number>();
    for (const item of items) {
      const key = normalizeTaskName(item.name);
      if (key) map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  };
  const orphanNames = orphanIds.map((id) => ({ id, name: names[id] ?? '' }));
  const orphanCount = byName(orphanNames);
  const bareCount = byName(bare);

  const attach: Reattached[] = [];
  const moved = new Set<string>();
  for (const task of bare) {
    const key = normalizeTaskName(task.name);
    if (!key || orphanCount.get(key) !== 1 || bareCount.get(key) !== 1) continue;
    const orphan = orphanNames.find((o) => normalizeTaskName(o.name) === key);
    if (!orphan) continue;
    attach.push({ from: orphan.id, to: task.id, name: task.name });
    moved.add(orphan.id);
  }

  const nextNames: Record<string, string> = {};
  for (const task of tasks)
    if (task.id in forms || attach.some((a) => a.to === task.id)) nextNames[task.id] = task.name;
  return { attach, names: nextNames, orphans: orphanIds.filter((id) => !moved.has(id)) };
}

function rewireSources(form: FormSpec, remap: Map<string, string>): FormSpec {
  let changed = false;
  const fields = form.fields.map((f) => {
    const source = f.kind === 'display' ? f.sourceTaskId : undefined;
    const to = source === undefined ? undefined : remap.get(source);
    if (to === undefined) return f;
    changed = true;
    return { ...f, sourceTaskId: to };
  });
  return changed ? { ...form, fields } : form;
}

/**
 * Call when the User Tasks of the diagram are known or changed. Re-attaches orphans by name, keeps the
 * stored task names current, and reports the orphans. Writes only when something changed; nothing is
 * deleted (see `pruneOrphans`). `display` fields that pointed at a moved form follow it.
 */
export function reconcileForms(tasks: UserTaskRef[]): ReconcileResult {
  const state = loadForms();
  const plan = planReconcile(state.forms, state.names, tasks);
  const forms: Record<string, FormSpec> = {};
  const names = { ...state.names };
  const remap = new Map(plan.attach.map((a) => [a.from, a.to]));
  for (const [id, form] of Object.entries(state.forms)) {
    const to = remap.get(id) ?? id;
    forms[to] = rewireSources(to === id ? form : { ...form, taskId: to }, remap);
  }
  for (const { from } of plan.attach) delete names[from];
  Object.assign(names, plan.names);

  const nameChanged =
    Object.keys(names).length !== Object.keys(state.names).length ||
    Object.entries(names).some(([id, name]) => state.names[id] !== name);
  if (plan.attach.length > 0 || nameChanged) writeState({ ...state, forms, names });
  return { reattached: plan.attach, orphans: plan.orphans };
}

/** The ids a set of stored forms moves to: a form follows its task only when the new id is free. */
function remapFor(
  moves: { from: string; to: string }[],
  taken: (id: string) => boolean,
  has: (id: string) => boolean,
): Map<string, string> {
  const remap = new Map<string, string>();
  for (const { from, to } of moves) {
    if (from === to || remap.has(from) || !has(from) || taken(to)) continue;
    remap.set(from, to);
  }
  return remap;
}

function rekeyed(
  forms: Record<string, FormSpec>,
  names: Record<string, string>,
  moves: { from: string; to: string }[],
): { forms: Record<string, FormSpec>; names: Record<string, string>; moved: number } {
  const remap = remapFor(moves, (id) => id in forms, (id) => id in forms);
  if (remap.size === 0) return { forms, names, moved: 0 };
  const nextForms: Record<string, FormSpec> = {};
  const nextNames: Record<string, string> = {};
  for (const [id, form] of Object.entries(forms)) {
    const to = remap.get(id) ?? id;
    nextForms[to] = rewireSources(to === id ? form : { ...form, taskId: to }, remap);
  }
  for (const [id, name] of Object.entries(names)) nextNames[remap.get(id) ?? id] = name;
  return { forms: nextForms, names: nextNames, moved: remap.size };
}

/**
 * Call when User Tasks took another id (the normalizer renames an id that clashes with another one). The
 * form of the old id moves to the new one, with its name, its `display` links and the copies in the undo
 * snapshots, so no form is left without its task. A form is never overwritten or deleted: when the new id
 * already has a form, the old one stays and `reconcileForms` may still match it by name.
 * Returns how many forms moved; 0 also when the write was refused.
 */
export function rekeyForms(moves: { from: string; to: string }[]): number {
  if (moves.length === 0) return 0;
  const state = loadForms();
  const next = rekeyed(state.forms, state.names, moves);
  // An entry of a newer build cannot be edited, only its key follows the task.
  const keptRemap = remapFor(
    moves,
    (id) => id in next.forms || id in state.kept,
    (id) => id in state.kept && !(id in state.forms),
  );
  if (next.moved === 0 && keptRemap.size === 0) return 0;
  const kept: Record<string, unknown> = {};
  for (const [id, entry] of Object.entries(state.kept)) {
    const to = keptRemap.get(id);
    const inner = entry as { taskId?: unknown } | null;
    kept[to ?? id] =
      to !== undefined && typeof inner === 'object' && inner !== null && inner.taskId === id
        ? { ...inner, taskId: to }
        : entry;
  }
  if (!writeState({ ...state, forms: next.forms, names: next.names, kept })) return 0;

  const snapshots = readSnapshots();
  let changed = false;
  const moved = snapshots.map((snap) => {
    const r = rekeyed(snap.forms, snap.names, moves);
    if (r.moved === 0) return snap;
    changed = true;
    return { ...snap, forms: r.forms, names: r.names };
  });
  if (changed) writeSnapshots(moved);
  return next.moved;
}

/** Task ids of stored forms that have no User Task in `tasks`. */
export function listOrphans(tasks: UserTaskRef[]): string[] {
  const ids = new Set(tasks.map((t) => t.id));
  return Object.keys(loadForms().forms).filter((id) => !ids.has(id));
}

/** Deletes the orphan forms; the "clean up orphan forms" action and the export step. Returns how many were removed. */
export function pruneOrphans(tasks: UserTaskRef[]): number {
  const state = loadForms();
  const ids = new Set(tasks.map((t) => t.id));
  const gone = Object.keys(state.forms).filter((id) => !ids.has(id));
  if (gone.length === 0) return 0;
  const forms = { ...state.forms };
  const names = { ...state.names };
  for (const id of gone) {
    delete forms[id];
    delete names[id];
  }
  return writeState({ ...state, forms, names }) ? gone.length : 0;
}

// --- Snapshots: the forms as they were before an AI generate, so "Undo form AI" can restore them. ---

export type FormSnapshot = {
  id: string;
  savedAt: string;
  label: string;
  forms: Record<string, FormSpec>;
  names: Record<string, string>;
};

function snapshotsAreNewer(port: StoragePort): boolean {
  const key = snapshotKey();
  if (hasNewerKey(port, FORM_SNAPSHOT_KEY_V1, key)) return true;
  // Only the head: the record can hold several diagrams' worth of forms.
  const version = /^\s*\{\s*"version"\s*:\s*(\d+)/.exec(port.get(key)?.slice(0, 64) ?? '')?.[1];
  return version !== undefined && Number(version) > 1;
}

function readSnapshots(): FormSnapshot[] {
  const port = getStoragePort();
  if (!port || snapshotsAreNewer(port)) return [];
  try {
    const parsed = JSON.parse(port.get(snapshotKey()) ?? 'null') as {
      version?: unknown;
      snapshots?: unknown;
    } | null;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.snapshots)) return [];
    const out: FormSnapshot[] = [];
    for (const item of parsed.snapshots as Record<string, unknown>[]) {
      if (typeof item?.id !== 'string' || typeof item.savedAt !== 'string') continue;
      const { forms, names } = formsFromParts(item.forms, item.names);
      out.push({
        id: item.id,
        savedAt: item.savedAt,
        label: typeof item.label === 'string' ? item.label : '',
        forms,
        names,
      });
    }
    return out.slice(-MAX_SNAPSHOTS);
  } catch {
    return [];
  }
}

function writeSnapshots(snapshots: FormSnapshot[]): boolean {
  const port = getStoragePort();
  if (!port || isTabStale() || snapshotsAreNewer(port)) return false;
  const key = snapshotKey();
  if (snapshots.length === 0) {
    port.remove(key);
    return true;
  }
  const write = (list: FormSnapshot[]) =>
    port.set(key, JSON.stringify({ version: 1, snapshots: list }));
  try {
    write(snapshots);
    return true;
  } catch {
    // A full store must not block editing: keep the newest snapshot and retry once.
    try {
      write(snapshots.slice(-1));
      return true;
    } catch {
      return false;
    }
  }
}

export function countFormSnapshots(): number {
  return readSnapshots().length;
}

export function getLatestFormSnapshot(): FormSnapshot | null {
  return readSnapshots().at(-1) ?? null;
}

/** Saves the current forms (max 5 kept, oldest dropped). Returns how many snapshots are stored. */
export function pushFormSnapshot(label = ''): number {
  const snapshots = readSnapshots();
  const { forms, names } = loadForms();
  const latest = snapshots.at(-1);
  if (latest && JSON.stringify(latest.forms) === JSON.stringify(forms)) return snapshots.length;
  snapshots.push({
    id: `fsnap-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    savedAt: new Date().toISOString(),
    label,
    forms,
    names,
  });
  if (snapshots.length > MAX_SNAPSHOTS) snapshots.splice(0, snapshots.length - MAX_SNAPSHOTS);
  writeSnapshots(snapshots);
  return readSnapshots().length;
}

/**
 * "Undo form AI": puts the latest snapshot back as the forms and drops it. Returns the restored forms,
 * or null when there is no snapshot or the write was refused (the snapshot is then kept).
 */
export function undoToFormSnapshot(): FormsState | null {
  const snapshots = readSnapshots();
  const latest = snapshots.pop();
  if (!latest) return null;
  const current = loadForms();
  const restored: FormsState = { forms: latest.forms, names: latest.names, kept: current.kept };
  if (!writeState(restored)) return null;
  writeSnapshots(snapshots);
  return restored;
}

export function clearFormSnapshots(): void {
  const port = getStoragePort();
  if (!port || isTabStale() || snapshotsAreNewer(port)) return;
  port.remove(snapshotKey());
}
