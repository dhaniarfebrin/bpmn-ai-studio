import { useEffect, useMemo } from 'react';
import { useAppStore } from '@/store/useAppStore';
import type { FormSpec } from '@/lib/forms/formSpec';
import { validateForm } from '@/lib/forms/formValidate';
import { t } from '@/i18n';
import type { MessageKey } from '@/i18n';
import { useBpmnModeler } from '@/features/bpmn/BpmnModelerContext';
import { useFormsStore } from './formsStore';
import { openForm } from './useFormsActions';
import { useTaskRows, type TaskRow } from './taskRows';

type Overlays = {
  add: (el: string, type: string, config: object) => string;
  remove: (id: string) => void;
};
type Registry = { get: (id: string) => unknown };
type Selection = { select: (el: unknown) => void };
type Bus = { on: (e: string, cb: () => void) => void; off: (e: string, cb: () => void) => void };

export type BadgeState = 'ai' | 'edited' | 'stale' | 'issue' | 'writing' | 'queued';

const hasError = (form: FormSpec | undefined): boolean => !!form && validateForm(form).some((i) => i.severity === 'error');

/** What the badge on a task shows; null for a task without a form that nothing is writing. */
export function badgeState(row: TaskRow, hasError: boolean): BadgeState | null {
  if (row.progress) return row.progress === 'queued' ? 'queued' : 'writing';
  if (row.status === 'none') return null;
  if (hasError) return 'issue';
  return row.status === 'stale' ? 'stale' : row.status;
}

const ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>';

function buildBadge(row: TaskRow, state: BadgeState, onOpen: () => void): HTMLElement {
  const anchor = document.createElement('div');
  anchor.className = 'fb-anchor';
  anchor.style.cssText = 'position:relative;width:0;height:0';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'fb-badge';
  button.dataset.state = state;
  button.dataset.testid = 'form-badge';
  button.dataset.task = row.id;
  button.style.cssText = 'position:absolute;right:0;top:0;white-space:nowrap';
  const status = t(`forms.status.${state === 'issue' ? 'ai' : state}` as MessageKey);
  const fields =
    row.fieldCount === 1 ? t('forms.fields.one') : t('forms.fields.other', { n: row.fieldCount });
  button.title = t('forms.badge.title', { status, fields });
  button.setAttribute('aria-label', t('forms.badge.open', { task: row.name || row.id }));
  button.innerHTML = ICON;
  if (state === 'ai' || state === 'edited' || state === 'issue' || state === 'stale') {
    const count = document.createElement('span');
    count.textContent = String(row.fieldCount);
    button.append(count);
  }
  const dot = document.createElement('span');
  dot.className = 'fb-dot';
  button.append(dot);
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    onOpen();
  });
  button.addEventListener('mousedown', (event) => event.stopPropagation());
  anchor.append(button);
  return anchor;
}

/**
 * Draws a small badge on every User Task that has a form, is waiting for one or is being written: field count,
 * and a dot for outdated, problem and writing. A click selects the task and opens its Form tab. Overlays are dropped
 * by a new import, so the badges are painted again on `import.done`.
 */
export function useFormBadges(): void {
  const { getModeler, canvasReady } = useBpmnModeler();
  const { rows } = useTaskRows();
  const forms = useFormsStore((s) => s.forms);
  const graph = useAppStore((s) => s.richGraph);

  const plan = useMemo(
    () =>
      rows
        .map((row) => ({ row, state: badgeState(row, hasError(forms[row.id])) }))
        .filter((p): p is { row: TaskRow; state: BadgeState } => p.state !== null),
    [rows, forms]
  );
  // The badges only depend on this: progress ticks of a running generation do not repaint them.
  const paintKey = plan.map((p) => `${p.row.id}|${p.state}|${p.row.fieldCount}|${p.row.name}`).join('\n');

  useEffect(() => {
    const modeler = getModeler();
    if (!modeler || plan.length === 0) return;
    const overlays = modeler.get<Overlays>('overlays');
    const registry = modeler.get<Registry>('elementRegistry');
    const selection = modeler.get<Selection>('selection');
    const bus = modeler.get<Bus>('eventBus');
    let ids: string[] = [];

    const clear = () => {
      for (const id of ids) {
        try {
          overlays.remove(id);
        } catch {
          /* the modeler was destroyed first */
        }
      }
      ids = [];
    };
    const paint = () => {
      clear();
      for (const { row, state } of plan) {
        const element = registry.get(row.id);
        if (!element) continue;
        const html = buildBadge(row, state, () => {
          selection.select(element);
          useFormsStore.getState().setTab('form');
          const app = useAppStore.getState();
          if (app.propertiesPanelCollapsed) app.togglePropertiesPanel();
          if (row.progress) openForm(row.id);
        });
        ids.push(overlays.add(row.id, 'forms-badge', { position: { right: 8, bottom: 11 }, html, scale: { min: 0.85, max: 1.5 } }));
      }
    };
    paint();
    bus.on('import.done', paint);
    return () => {
      bus.off('import.done', paint);
      clear();
    };
    // `plan` is read through `paintKey`: it changes only when a badge would look different.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [getModeler, canvasReady, graph, paintKey]);
}
