import { BLANK_START_EVENT_ID } from '@/lib/constants';

type Registry = { getAll: () => { id?: string; type?: string; parent?: unknown }[] };

// True when the canvas holds anything beyond the blank canvas's lone start event: every
// shape and connection counts, containers included. The root and labels do not.
export function canvasHasDrawing(modeler: unknown): boolean {
  const registry = (modeler as { get: (name: string) => unknown }).get('elementRegistry') as Registry;
  return registry
    .getAll()
    .some((el) => el.parent && el.type !== 'label' && el.id !== BLANK_START_EVENT_ID);
}

