import { useEffect, useRef, useState } from 'react';
import camundaDescriptor from 'camunda-dmn-moddle/resources/camunda.json' with { type: 'json' };
import zeebeDescriptor from 'zeebe-dmn-moddle/resources/zeebe.json' with { type: 'json' };
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/i18n';
import { decisionUsers, removedIds, retargetReferences } from './decisionUsage';
import { pickedId, selectedItems, type Node } from './dmnSelected';
import { currentDmnTarget, useDmnStore, type DmnViewItem, type DmnViewType } from './dmnStore';
// dmn-js brings its own stylesheets; diagram-js.css is already loaded with bpmn-js (same diagram-js).
import 'dmn-js/dist/assets/dmn-js-shared.css';
import 'dmn-js/dist/assets/dmn-js-drd.css';
import 'dmn-js/dist/assets/dmn-js-decision-table.css';
import 'dmn-js/dist/assets/dmn-js-decision-table-controls.css';
import 'dmn-js/dist/assets/dmn-js-literal-expression.css';
import 'dmn-js/dist/assets/dmn-js-boxed-expression.css';
import 'dmn-js/dist/assets/dmn-js-boxed-expression-controls.css';
import 'dmn-js/dist/assets/dmn-font/css/dmn-embedded.css';

const SAVE_DELAY_MS = 500;

/** The parts of dmn-js (and of the moddle elements it hands out) this editor reads. */
interface Element {
  $type: string;
  id?: string;
  name?: string;
  decisionLogic?: { $type?: string; hitPolicy?: string; rule?: Rule[] };
}
interface Rule {
  id?: string;
  inputEntry?: { id?: string }[];
  outputEntry?: { id?: string }[];
}
interface View {
  type: DmnViewType;
  element: Element;
}
interface Viewer {
  get(name: string, strict?: boolean): unknown;
  on(event: string, callback: (event: unknown) => void): void;
}
// diagram-js reports `newSelection` (shapes); the decision table's table-js reports `selection` (one cell). Both carry a business object.
interface SelectionChange {
  newSelection?: { businessObject?: Node }[];
  selection?: { id?: string; businessObject?: Node };
}
interface Stack {
  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;
}
// The ambient declaration of dmn-js (src/types/dmn-js.d.ts) is minimal; this is the slice the editor reads.
interface Modeler {
  importXML(xml: string): Promise<unknown>;
  saveXML(options: { format: boolean }): Promise<{ xml: string }>;
  getDefinitions(): { drgElement?: Element[] } | undefined;
  getViews(): View[];
  getActiveView(): View | undefined;
  getActiveViewer(): Viewer | undefined;
  open(view: View): Promise<unknown>;
  on<E = unknown>(event: string, callback: (event: E) => void): void;
  destroy(): void;
}

const moddleExtensions = (target: 'none' | 'c7' | 'c8') =>
  target === 'c7' ? { camunda: camundaDescriptor } : target === 'c8' ? { zeebe: zeebeDescriptor } : undefined;

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

function viewItem(view: View): DmnViewItem {
  const { element } = view;
  const logic = element.decisionLogic;
  return {
    id: view.type === 'drd' ? 'drd' : (element.id ?? ''),
    type: view.type,
    name: element.name ?? '',
    ...(view.type === 'decisionTable'
      ? { rules: logic?.rule?.length ?? 0, hitPolicy: logic?.hitPolicy ?? 'UNIQUE' }
      : {}),
  };
}

/**
 * Marks the table rows of the rules in `ids` (the ones the AI wrote or changed) on the open decision table. A row has
 * no id in the DOM, so it is found through its cells, whose ids are the ids of the rule's entries.
 */
function markChangedRows(host: HTMLElement | null, modeler: Modeler | null, ids: readonly string[]) {
  if (!host) return;
  host.querySelectorAll<HTMLElement>('tr[data-dm-changed]').forEach((row) => delete row.dataset.dmChanged);
  if (ids.length === 0 || !modeler) return;
  const wanted = new Set(ids);
  const rules = modeler.getActiveView()?.element.decisionLogic?.rule ?? [];
  for (const rule of rules) {
    if (!rule.id || !wanted.has(rule.id)) continue;
    for (const entry of [...(rule.inputEntry ?? []), ...(rule.outputEntry ?? [])]) {
      const cell = entry.id ? host.querySelector(`td[data-element-id="${CSS.escape(entry.id)}"]`) : null;
      const row = cell?.closest('tr');
      if (row) {
        (row as HTMLElement).dataset.dmChanged = 'true';
        break;
      }
    }
  }
}

const activeStack = (modeler: Modeler | null) =>
  modeler?.getActiveViewer()?.get('commandStack', false) as Stack | undefined;

const decisionMap = (modeler: Modeler) =>
  new Map(
    (modeler.getDefinitions()?.drgElement ?? [])
      .filter((element) => element.$type === 'dmn:Decision' && element.id)
      .map((element) => [element.id as string, element.name ?? ''] as const),
  );

/**
 * Looks at the ids of the diagram's elements against `seen` (element -> the id it had). An id that changed, by an
 * edit or by its undo or redo, takes the references to it along: dmn-js renames the element, not the `href`s that
 * point at it, and undo restores the id only. Returns the ids that were replaced, and updates `seen`.
 */
function followIds(modeler: Modeler, seen: Map<Element, string>): Set<string> {
  const elements = modeler.getDefinitions()?.drgElement ?? [];
  const renamed = new Set<string>();
  const next = new Map<Element, string>();
  for (const element of elements) {
    if (!element.id) continue;
    const before = seen.get(element);
    if (before !== undefined && before !== element.id) {
      retargetReferences(elements, before, element.id);
      renamed.add(before);
    }
    next.set(element, element.id);
  }
  seen.clear();
  for (const [element, id] of next) seen.set(element, id);
  return renamed;
}

/** Tells the store what the modeler can open and whether undo and redo have anything to do. */
function reportState(modeler: Modeler) {
  const stack = activeStack(modeler);
  const active = modeler.getActiveView();
  useDmnStore.getState().setEditorState({
    views: modeler.getViews().map(viewItem),
    activeId: active ? viewItem(active).id : null,
    canUndo: stack?.canUndo() ?? false,
    canRedo: stack?.canRedo() ?? false,
  });
}

/**
 * Owns the dmn-js modeler of the Decisions workspace: loads dmn-js on first mount (its own chunk), shows the stored
 * document, writes every change back (debounced), reports what it can open to the store, and is destroyed when the
 * workspace closes. It binds no keyboard: the workspace handles undo and redo, and Escape leaves the workspace.
 */
export default function DmnEditor() {
  const t = useT();
  const hostRef = useRef<HTMLDivElement>(null);
  const modelerRef = useRef<Modeler | null>(null);
  const importedRef = useRef(-1);
  // Ids and names of the decisions as last seen: a decision missing from the next look was deleted.
  const knownRef = useRef(new Map<string, string>());
  // The id each element had when last looked at (see followIds).
  const seenIdsRef = useRef(new Map<Element, string>());
  // The ids the user picked (a decision, a row, a column), in order; the store holds them as items for the chips.
  const pickedRef = useRef<string[]>([]);
  const [ready, setReady] = useState(false);
  const revision = useDmnStore((s) => s.revision);

  useEffect(() => {
    let disposed = false;
    let dirty = false;
    let renaming = false;
    let timer: number | undefined;
    let observer: ResizeObserver | undefined;
    const hostNode = hostRef.current;

    const store = () => useDmnStore.getState();
    let lastActive: string | null = null;
    // A picked column has no dmn-js selection to show it, so its header cell gets a mark of ours.
    const markColumns = () => {
      const host = hostRef.current;
      if (!host) return;
      const columns = new Set(store().selected.filter((item) => item.kind === 'input' || item.kind === 'output').map((item) => item.id));
      host.querySelectorAll<HTMLElement>('th[data-col-id]').forEach((th) => {
        if (columns.has(th.dataset.colId ?? '')) th.dataset.dmSelected = 'true';
        else delete th.dataset.dmSelected;
      });
    };
    // The picked ids, read again from the document: a rename shows in the chip, a deleted row drops out.
    const commitPicked = (ids: string[]) => {
      const items = selectedItems(modelerRef.current?.getDefinitions(), ids);
      pickedRef.current = items.map((item) => item.id);
      store().setSelected(items);
      markColumns();
    };
    const refresh = () => {
      const modeler = modelerRef.current;
      if (!modeler) return;
      reportState(modeler);
      // Another view is another selection.
      const active = modeler.getActiveView();
      const activeId = active ? viewItem(active).id : null;
      if (activeId !== lastActive) {
        lastActive = activeId;
        if (pickedRef.current.length > 0) commitPicked([]);
      }
    };

    const onHostClick = (event: MouseEvent) => {
      const header = (event.target as HTMLElement | null)?.closest('th[data-col-id]');
      const id = header?.getAttribute('data-col-id');
      if (id) commitPicked([id]);
    };

    const save = async (): Promise<string | null> => {
      const modeler = modelerRef.current;
      if (!dirty || !modeler) return null;
      dirty = false;
      try {
        const { xml } = await modeler.saveXML({ format: true });
        if (!store().commitEdit(xml)) dirty = true;
        return xml;
      } catch (err) {
        dirty = true;
        store().setNotice({ tone: 'error', text: t('dmn.save.failed'), body: messageOf(err) });
        return null;
      }
    };

    // A decision deleted in the diagram while Business Rule Tasks link to it: say so and offer Undo (no rewrite).
    const watchRemovals = (modeler: Modeler, viewer: Viewer | undefined, renamed: Set<string>) => {
      const now = decisionMap(modeler);
      const known = knownRef.current;
      // A decision whose id changed (or changed back, by undo) is not a deleted one.
      const gone = renaming ? [] : removedIds(known.keys(), now.keys()).filter((id) => !renamed.has(id));
      knownRef.current = now;
      if (gone.length === 0) return;
      const graph = useAppStore.getState().richGraph;
      const used = gone.filter((id) => decisionUsers(graph, id).length > 0);
      if (used.length === 0) return;
      const users = new Set(used.flatMap((id) => decisionUsers(graph, id).map((user) => user.id)));
      const stack = viewer?.get('commandStack', false) as Stack | undefined;
      store().setRemoved({
        text: t(users.size === 1 ? 'dmn.removed.one' : 'dmn.removed.other', {
          name: used.map((id) => known.get(id) || id).join(', '),
          n: users.size,
        }),
        undo: () => stack?.undo(),
      });
    };

    const onChange = (modeler: Modeler, viewer: Viewer) => {
      dirty = true;
      // The user's own edit ends the marks of the AI's change.
      if (store().changedRules.length > 0) store().setChangedRules([]);
      refresh();
      if (pickedRef.current.length > 0) commitPicked(pickedRef.current);
      watchRemovals(modeler, viewer, followIds(modeler, seenIdsRef.current));
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void save(), SAVE_DELAY_MS);
    };

    // The marks follow the store: set by an AI change, cleared by the user's first edit.
    const unsubscribe = useDmnStore.subscribe((state, previous) => {
      if (state.changedRules !== previous.changedRules) markChangedRows(hostRef.current, modelerRef.current, state.changedRules);
    });

    void import('dmn-js/lib/Modeler')
      .then(({ default: Dmn }) => {
        const host = hostRef.current;
        if (disposed || !host) return;
        const modeler = new Dmn({
          container: host,
          moddleExtensions: moddleExtensions(currentDmnTarget()),
        }) as unknown as Modeler;
        modelerRef.current = modeler;
        modeler.on('views.changed', refresh);
        modeler.on<{ viewer: Viewer }>('viewer.created', ({ viewer }) => {
          viewer.on('commandStack.changed', () => onChange(modeler, viewer));
          viewer.on('selection.changed', (event) => {
            const { newSelection, selection } = event as SelectionChange;
            const picked = newSelection
              ? newSelection.map((shape) => pickedId(shape.businessObject))
              // The name box of a decision table has no business object: it stands for the open decision.
              : [selection?.id === '__decisionProperties_name' ? (modeler.getActiveView()?.element.id ?? null) : pickedId(selection?.businessObject)];
            commitPicked([...new Set(picked.filter((id): id is string => id !== null))]);
          });
        });
        // A column header is not a dmn-js selection: one click picks it.
        host.addEventListener('click', onHostClick);
        // dmn-js does not fit the diagram of requirements to its card: do it once it is drawn.
        modeler.on<{ view: View; error: unknown }>('import.render.complete', ({ view, error }) => {
          if (!error && view.type === 'decisionTable') markChangedRows(hostRef.current, modeler, store().changedRules);
          if (error || view.type !== 'drd') return;
          const canvas = modeler.getActiveViewer()?.get('canvas', false) as
            | { zoom(level: string, center?: string): void }
            | undefined;
          canvas?.zoom('fit-viewport', 'auto');
        });
        // The card changes width when the Assistant opens or the window resizes: the diagram needs to know.
        if (typeof ResizeObserver !== 'undefined') {
          observer = new ResizeObserver(() =>
            (modeler.getActiveViewer()?.get('canvas', false) as { resized(): void } | undefined)?.resized(),
          );
          observer.observe(host);
        }
        store().setApi({
          open: (id) => {
            const view = modeler
              .getViews()
              .find((v) => (id === 'drd' ? v.type === 'drd' : v.element.id === id));
            if (view) void modeler.open(view).catch(() => undefined);
          },
          deselect: (id) => {
            const viewer = modeler.getActiveViewer();
            const selection = viewer?.get('selection', false) as
              | { deselect(element?: unknown): void }
              | undefined;
            const shape = (viewer?.get('elementRegistry', false) as { get(id: string): unknown } | undefined)?.get(id);
            // A drawn item is deselected on the diagram, a row on the table; a column is only ours.
            if (shape) selection?.deselect(shape);
            else if (selectedItems(modeler.getDefinitions(), [id])[0]?.kind === 'rule') selection?.deselect();
            commitPicked(pickedRef.current.filter((picked) => picked !== id));
          },
          undo: () => activeStack(modeler)?.undo(),
          redo: () => activeStack(modeler)?.redo(),
          flush: async () => {
            window.clearTimeout(timer);
            return save();
          },
          setDecisionId: (id) => {
            const view = modeler.getActiveView();
            const viewer = modeler.getActiveViewer();
            const modeling = viewer?.get('modeling', false) as
              | { editDecisionTableId?(id: string): void; editDecisionId?(id: string): void }
              | undefined;
            if (!view || !modeling || (view.type !== 'decisionTable' && view.type !== 'literalExpression')) return false;
            const from = view.element.id ?? '';
            renaming = true;
            try {
              if (view.type === 'decisionTable') modeling.editDecisionTableId?.(id);
              else modeling.editDecisionId?.(id);
            } finally {
              renaming = false;
            }
            retargetReferences(modeler.getDefinitions()?.drgElement, from, id);
            followIds(modeler, seenIdsRef.current);
            knownRef.current = decisionMap(modeler);
            dirty = true;
            refresh();
            window.clearTimeout(timer);
            timer = window.setTimeout(() => void save(), SAVE_DELAY_MS);
            return true;
          },
        });
        setReady(true);
      })
      .catch((err: unknown) => {
        if (!disposed) store().setLoadError(messageOf(err));
      });

    return () => {
      disposed = true;
      unsubscribe();
      window.clearTimeout(timer);
      observer?.disconnect();
      hostNode?.removeEventListener('click', onHostClick);
      const modeler = modelerRef.current;
      modelerRef.current = null;
      store().setApi(null);
      store().setEditorState({ views: [], activeId: null, canUndo: false, canRedo: false });
      if (!modeler) return;
      const destroy = () => {
        try {
          modeler.destroy();
        } catch {
          // Already torn down.
        }
      };
      // Edits not written yet are written before the modeler goes.
      if (dirty) {
        void modeler
          .saveXML({ format: true })
          .then(({ xml }) => useDmnStore.getState().commitEdit(xml))
          .catch(() => undefined)
          .finally(destroy);
      } else destroy();
    };
    // The modeler is created once; the document it shows is imported by the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Show the stored document: on mount, and again whenever it was replaced from outside (import, new decision, undo).
  useEffect(() => {
    const modeler = modelerRef.current;
    if (!ready || !modeler || importedRef.current === revision) return;
    importedRef.current = revision;
    const { xml, focusId } = useDmnStore.getState();
    if (!xml) return;
    let cancelled = false;
    void (async () => {
      try {
        await modeler.importXML(xml);
        if (cancelled) return;
        useDmnStore.getState().setLoadError(null);
        const focus = focusId ? modeler.getViews().find((v) => v.element.id === focusId) : undefined;
        if (focus) await modeler.open(focus);
        markChangedRows(hostRef.current, modeler, useDmnStore.getState().changedRules);
        knownRef.current = decisionMap(modeler);
        followIds(modeler, seenIdsRef.current);
        // The document was replaced (an AI change, an undo): what was picked in the old one is not picked now.
        pickedRef.current = [];
        useDmnStore.getState().setSelected([]);
        reportState(modeler);
      } catch (err) {
        if (!cancelled) useDmnStore.getState().setLoadError(messageOf(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, revision]);

  return (
    <>
      <div ref={hostRef} className="dm-host" data-testid="dmn-host" data-status={ready ? 'ready' : 'loading'} />
      {!ready && <div className="dm-loading">{t('dmn.ws.loading')}</div>}
    </>
  );
}
