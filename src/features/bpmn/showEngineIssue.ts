import type { EngineIssue } from '@/lib/engineLint/engineLint';
import { useAppStore } from '@/store/useAppStore';
import { useFormsStore } from '@/features/forms/formsStore';

type Shape = { id: string; parent?: unknown };
type Services = {
  selection: { select: (elements: Shape | Shape[] | null) => void };
  elementRegistry: { get: (id: string) => Shape | undefined };
  eventBus: { fire: (event: string, payload: object) => void };
};

// The panel mounts its fields after the selection changes, and a closed card only becomes visible (so focusable)
// when its slide ends (BpmnCanvas): wait for that before pointing at a field.
const PANEL_REDRAW_MS = 80;
const CARD_SLIDE_MS = 280;

/**
 * Takes the user to what an engine check is about: selects the step (the diagram's root for the process itself),
 * opens the Properties card on its Properties tab, then points the panel at the first field of the check, which
 * opens its group and focuses it. A check without a field only selects the step. Returns false when the step is gone.
 */
export function showEngineIssue(modeler: { get: (name: string) => unknown } | null, issue: EngineIssue): boolean {
  if (!modeler) return false;
  let services: Services;
  try {
    services = {
      selection: modeler.get('selection') as Services['selection'],
      elementRegistry: modeler.get('elementRegistry') as Services['elementRegistry'],
      eventBus: modeler.get('eventBus') as Services['eventBus'],
    };
  } catch {
    return false;
  }
  const element = services.elementRegistry.get(issue.elementId);
  if (!element) return false;
  // The root is not an item: the panel shows the process when nothing is selected.
  services.selection.select(element.parent ? element : null);

  const { propertiesPanelCollapsed, togglePropertiesPanel } = useAppStore.getState();
  if (propertiesPanelCollapsed) togglePropertiesPanel();
  useFormsStore.getState().setTab('properties');

  const id = issue.entryIds[0];
  if (id) {
    window.setTimeout(
      () => services.eventBus.fire('propertiesPanel.showEntry', { id, focus: true }),
      propertiesPanelCollapsed ? CARD_SLIDE_MS : PANEL_REDRAW_MS,
    );
  }
  return true;
}
