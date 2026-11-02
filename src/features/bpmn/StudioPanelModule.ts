import { MARKER } from '@/lib/enginePlaceholders';

// Ids the engine providers give their "Extension properties" list (zeebe and camunda namespaces).
const EXTENSION_GROUPS = ['Zeebe__ExtensionProperties', 'CamundaPlatform__ExtensionProperties'];

// The engine providers register at 500. This one goes after them, so it sees the groups they added.
const PRIORITY = 100;

type Item = { label?: string };
type Group = { id?: string; items?: Item[] };
type PanelLike = {
  registerProvider: (priority: number, provider: { getGroups: () => (groups: Group[]) => Group[] }) => void;
};

/**
 * Hides the internal placeholder marker row in the properties panel. The marker stays in the diagram
 * and the export; only the row goes. The group stays when it is left empty, so a step with nothing
 * but the marker can still add an extension property. Item ids and the remove and add handlers are
 * bound to the real list, so filtering the rows changes nothing for the rows left.
 */
export function hideMarker(groups: Group[]): Group[] {
  return groups.map((group) =>
    group.id && EXTENSION_GROUPS.includes(group.id) && group.items?.some((item) => item.label === MARKER)
      ? { ...group, items: group.items.filter((item) => item.label !== MARKER) }
      : group
  );
}

export class StudioPanel {
  static $inject = ['propertiesPanel'];

  constructor(propertiesPanel: PanelLike) {
    propertiesPanel.registerProvider(PRIORITY, { getGroups: () => hideMarker });
  }
}

export const StudioPanelModule = {
  __init__: ['studioPanel'],
  studioPanel: ['type', StudioPanel],
};
