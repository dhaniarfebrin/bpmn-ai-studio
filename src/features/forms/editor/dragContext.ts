import { createContext, useContext } from 'react';

/** Id of the paper as a drop zone: it only matters while the form has no field to drop next to. */
export const PAPER_DROP_ID = 'form-paper';
export const PALETTE_PREFIX = 'palette:';
export const paletteDragId = (itemId: string) => `${PALETTE_PREFIX}${itemId}`;
export const paletteIdOf = (id: string | number): string | null =>
  String(id).startsWith(PALETTE_PREFIX) ? String(id).slice(PALETTE_PREFIX.length) : null;

/** True from pick-up to drop. The workspace's Escape (back to the diagram) must not fire while a drag is cancelled. */
let dragging = false;
export const isEditorDragging = (): boolean => dragging;
export const setEditorDragging = (on: boolean): void => {
  dragging = on;
};

export interface DragInfo {
  kind: 'field' | 'palette';
  /** Field id, or palette item id. */
  id: string;
  /** Fields moving together (a multi-selection dragged by one of its members). */
  group: string[];
}
export interface DropInfo {
  overId: string | null;
  side: 'before' | 'after';
}

export interface DragState {
  drag: DragInfo | null;
  drop: DropInfo | null;
  /** The pointer left the form: letting go cancels. */
  outside: boolean;
  /** The drop is allowed but would put a field above the one that decides when it shows. */
  warning: string | null;
}
export const DragCtx = createContext<DragState>({
  drag: null,
  drop: null,
  outside: false,
  warning: null,
});
export const useEditorDrag = (): DragState => useContext(DragCtx);
