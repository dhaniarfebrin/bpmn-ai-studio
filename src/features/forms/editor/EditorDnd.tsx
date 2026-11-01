import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useSensor,
  useSensors,
  type Active,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
  type DragOverEvent,
  type DragStartEvent,
  type Over,
} from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { t } from '@/i18n';
import type { FormSpec } from '@/lib/forms/formSpec';
import { FieldView } from '../FormFields';
import {
  DragCtx,
  PAPER_DROP_ID,
  paletteIdOf,
  setEditorDragging,
  type DragInfo,
  type DropInfo,
} from './dragContext';
import { PALETTE_ITEMS, paletteItem } from './palette';
import { conditionOrderWarning, orderAfterMove } from './formEditor';

interface EditorDndProps {
  form: FormSpec | undefined;
  selection: readonly string[];
  disabled: boolean;
  /** New order of the field ids after a field (or group) moved. */
  onReorder: (order: string[]) => void;
  /** A palette item dropped next to a field (or at the end when `anchorId` is null). */
  onAdd: (itemId: string, anchorId: string | null, side: 'before' | 'after') => void;
  onPickUp: (fieldId: string) => void;
  children: ReactNode;
}

/** Pointer: the card under it, or the nearest one when it is in a gap. Keyboard: the nearest card. Outside the paper: none. */
const collide: CollisionDetection = (args) => {
  const cards = args.droppableContainers.filter((c) => c.id !== PAPER_DROP_ID);
  const nearest = () =>
    closestCenter({
      ...args,
      droppableContainers: cards.length ? cards : args.droppableContainers,
    });
  if (!args.pointerCoordinates) return nearest();
  const hits = pointerWithin(args);
  if (hits.length === 0) return [];
  const onCard = hits.filter((h) => h.id !== PAPER_DROP_ID);
  return onCard.length > 0 ? onCard : nearest();
};

const labelOf = (form: FormSpec | undefined, active: Active): string => {
  const item = paletteIdOf(active.id);
  if (item) {
    const found = paletteItem(item);
    return found ? t(found.label) : item;
  }
  return form?.fields.find((f) => f.id === active.id)?.label || t('forms.dnd.unnamed');
};

export function EditorDnd({
  form,
  selection,
  disabled,
  onReorder,
  onAdd,
  onPickUp,
  children,
}: EditorDndProps) {
  const ids = useMemo(() => form?.fields.map((f) => f.id) ?? [], [form]);
  const [drag, setDrag] = useState<DragInfo | null>(null);
  const [drop, setDrop] = useState<DropInfo | null>(null);
  const [outside, setOutside] = useState(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );
  const total = ids.length;
  const position = (id: string | number) => ids.indexOf(String(id)) + 1;

  const targetOf = (active: Active, over: Over | null): DropInfo | null => {
    if (!over) return null;
    if (over.id === PAPER_DROP_ID) return { overId: ids[ids.length - 1] ?? null, side: 'after' };
    const overId = String(over.id);
    const palette = paletteIdOf(active.id);
    if (!palette) {
      const from = ids.indexOf(String(active.id));
      return { overId, side: ids.indexOf(overId) > from ? 'after' : 'before' };
    }
    const moved = active.rect.current.translated;
    if (!moved) return { overId, side: 'after' };
    const width = form?.fields.find((f) => f.id === overId)?.width;
    const partial = width === 'half' || width === 'third';
    const before = partial
      ? moved.left + moved.width / 2 < over.rect.left + over.rect.width / 2
      : moved.top + moved.height / 2 < over.rect.top + over.rect.height / 2;
    return { overId, side: before ? 'before' : 'after' };
  };

  const start = (e: DragStartEvent) => {
    const itemId = paletteIdOf(e.active.id);
    const id = String(e.active.id);
    if (itemId) setDrag({ kind: 'palette', id: itemId, group: [] });
    else {
      const group =
        selection.length > 1 && selection.includes(id)
          ? ids.filter((x) => selection.includes(x))
          : [id];
      setDrag({ kind: 'field', id, group });
      onPickUp(id);
    }
    setDrop(null);
    setOutside(false);
    setEditorDragging(true);
  };
  // `over` fires only when the card under the pointer changes; the side of a card and leaving the form need every move.
  const over = (e: DragOverEvent | DragMoveEvent) => {
    setOutside(!e.over);
    const next = targetOf(e.active, e.over);
    setDrop((prev) => (prev?.overId === next?.overId && prev?.side === next?.side ? prev : next));
  };
  const clear = () => {
    // After the key event that cancelled the drag has been handled everywhere.
    setTimeout(() => {
      setEditorDragging(false);
    }, 0);
    setDrag(null);
    setDrop(null);
    setOutside(false);
  };
  const end = (e: DragEndEvent) => {
    const info = drag;
    const target = targetOf(e.active, e.over);
    clear();
    if (!info || !target || disabled) return;
    if (info.kind === 'palette') onAdd(info.id, target.overId, target.side);
    else if (form && target.overId) {
      const order = orderAfterMove(form, info.group, target.overId, target.side);
      if (order) onReorder(order);
    }
  };

  const announcements: Announcements = {
    onDragStart: ({ active }) =>
      paletteIdOf(active.id)
        ? t('forms.dnd.pickedPalette', { name: labelOf(form, active) })
        : t('forms.dnd.picked', { name: labelOf(form, active), n: position(active.id), total }),
    // dnd-kit fires a "over" for the field itself right after the pick-up and would overwrite "Picked up".
    onDragOver: ({ active, over: o }) => {
      if (!o || o.id === active.id) return undefined;
      const spot = o.id === PAPER_DROP_ID ? total + 1 : position(o.id);
      return t('forms.dnd.over', {
        name: labelOf(form, active),
        n: Math.max(spot, 1),
        total: Math.max(total, 1),
      });
    },
    onDragEnd: ({ active, over: o }) => {
      if (!o) return t('forms.dnd.cancelled', { name: labelOf(form, active) });
      const spot = o.id === PAPER_DROP_ID ? total : position(o.id);
      return paletteIdOf(active.id)
        ? t('forms.dnd.addedPalette', { name: labelOf(form, active), n: Math.max(spot, 1) })
        : t('forms.dnd.dropped', { name: labelOf(form, active), n: Math.max(spot, 1), total });
    },
    onDragCancel: ({ active }) => t('forms.dnd.cancelled', { name: labelOf(form, active) }),
  };

  const activeField =
    drag?.kind === 'field' ? form?.fields.find((f) => f.id === drag.id) : undefined;
  const activeItem =
    drag?.kind === 'palette' ? PALETTE_ITEMS.find((i) => i.id === drag.id) : undefined;
  const warning = useMemo(() => {
    if (!form || drag?.kind !== 'field' || !drop?.overId) return null;
    const order = orderAfterMove(form, drag.group, drop.overId, drop.side);
    const found = order && conditionOrderWarning(form, order);
    return found ? t('forms.dnd.warnOrder', found) : null;
  }, [form, drag, drop]);
  const state = useMemo(() => ({ drag, drop, outside, warning }), [drag, drop, outside, warning]);

  // The line under the top bar that says where the drop lands, like the mockup's tooltip.
  let hint: string | null = null;
  if (drag) {
    const name =
      drag.kind === 'palette'
        ? t(paletteItem(drag.id)?.label ?? 'forms.dnd.unnamed')
        : activeField?.label || t('forms.dnd.unnamed');
    const at = drop?.overId
      ? ids.indexOf(drop.overId) + (drag.kind === 'palette' && drop.side === 'after' ? 2 : 1)
      : 1;
    hint = outside
      ? t('forms.dnd.outside')
      : t('forms.dnd.hint', {
          name,
          n: Math.max(1, Math.min(at, total + (drag.kind === 'palette' ? 1 : 0))),
          total: total + (drag.kind === 'palette' ? 1 : 0),
        });
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collide}
      // The paper scrolls under a drag; the palette must not scroll along when a drag starts in it.
      autoScroll={{
        acceleration: 14,
        threshold: { x: 0, y: 0.16 },
        canScroll: (el) => !el.closest('.fe-pal-scroll'),
      }}
      accessibility={{
        announcements,
        screenReaderInstructions: { draggable: t('forms.dnd.instructions') },
      }}
      onDragStart={start}
      onDragOver={over}
      onDragMove={over}
      onDragEnd={end}
      onDragCancel={clear}
    >
      <SortableContext items={ids} strategy={() => null}>
        <DragCtx.Provider value={state}>{children}</DragCtx.Provider>
      </SortableContext>
      {hint && (
        <div className="fe-hint-wrap" aria-hidden="true">
          <div
            className="fe-hint"
            data-tone={outside ? 'danger' : warning ? 'warn' : undefined}
            data-testid="form-drag-hint"
          >
            {warning && !outside ? warning : hint}
          </div>
        </div>
      )}
      <DragOverlay dropAnimation={{ duration: 160, easing: 'ease-out' }}>
        {activeField && (
          <div className="fe-lift" data-testid="form-drag-overlay">
            <FieldView field={activeField} mode="card" showKey />
            {drag && drag.group.length > 1 && (
              <span className="fe-lift-count">{drag.group.length}</span>
            )}
          </div>
        )}
        {activeItem && (
          <div className="fe-lift-chip" data-testid="form-drag-overlay">
            <activeItem.icon size={16} strokeWidth={1.75} aria-hidden="true" />
            {t(activeItem.label)}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
