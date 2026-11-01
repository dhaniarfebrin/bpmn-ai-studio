import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEventHandler, PointerEventHandler } from 'react';
import { useDraggable } from '@dnd-kit/core';
import { GripVertical, LayoutTemplate, Search } from 'lucide-react';
import { useT } from '@/i18n';
import { FIELD_TEMPLATES, PALETTE_GROUPS, searchPalette, type PaletteItem } from './palette';
import { paletteDragId } from './dragContext';

interface Props {
  disabled: boolean;
  onAdd: (itemId: string) => void;
  onTemplate: (templateId: string) => void;
}

/**
 * One row of the palette. Clicking (or Enter on the row) adds the field below the selected one. Dragging works from
 * the whole row with a pointer and from the grip with the keyboard: the grip is a separate control, because a node
 * that both clicks and starts a drag on Enter would never add anything from the keyboard.
 */
function PaletteRow({
  item,
  disabled,
  onAdd,
}: {
  item: PaletteItem;
  disabled: boolean;
  onAdd: () => void;
}) {
  const t = useT();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({
    id: paletteDragId(item.id),
    disabled,
  });
  const Icon = item.icon;
  return (
    <div
      ref={setNodeRef}
      className="fe-pal-item"
      data-dragging={isDragging || undefined}
      data-testid={`palette-${item.id}`}
      onPointerDown={listeners?.onPointerDown as PointerEventHandler<HTMLDivElement> | undefined}
    >
      <button
        type="button"
        className="fe-pal-add"
        disabled={disabled}
        onClick={onAdd}
        aria-label={t('forms.pal.add', { name: t(item.label) })}
      >
        <span className="fe-pal-tile">
          <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <span className="fe-pal-label">{t(item.label)}</span>
      </button>
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        className="fe-pal-grip"
        aria-label={t('forms.pal.drag', { name: t(item.label) })}
        onKeyDown={listeners?.onKeyDown as KeyboardEventHandler<HTMLButtonElement> | undefined}
        disabled={disabled}
      >
        <GripVertical size={16} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  );
}

/** The left card of the editor: search, field kinds by group, and ready-made groups of fields. */
export function FieldsPalette({ disabled, onAdd, onTemplate }: Props) {
  const t = useT();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const found = useMemo(() => searchPalette(query, (item) => t(item.label)), [query, t]);

  // `/` jumps to the search box, as in the mockup.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      if (el && (el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName))) return;
      e.preventDefault();
      inputRef.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const templates = FIELD_TEMPLATES.filter(
    (tpl) => !query.trim() || t(tpl.label).toLowerCase().includes(query.trim().toLowerCase())
  );

  return (
    <aside
      className="fl-card fe-palette"
      data-testid="form-palette"
      aria-label={t('forms.pal.title')}
      data-disabled={disabled || undefined}
    >
      <div className="fe-pal-search">
        <label className="fl-input" htmlFor="fe-pal-q">
          <span className="fe-pal-search-lead">
            <Search size={14} strokeWidth={1.75} aria-hidden="true" />
            <input
              id="fe-pal-q"
              ref={inputRef}
              type="search"
              value={query}
              placeholder={t('forms.pal.search')}
              aria-label={t('forms.pal.search')}
              autoComplete="off"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) {
                  e.stopPropagation();
                  setQuery('');
                }
              }}
            />
          </span>
          <span className="fl-kbd" aria-hidden="true">
            /
          </span>
        </label>
      </div>
      <div className="fe-pal-scroll">
        {PALETTE_GROUPS.map((group) => {
          const items = found.filter((i) => i.group === group);
          if (items.length === 0) return null;
          return (
            <section
              key={group}
              className="fe-pal-group"
              aria-label={t(`forms.pal.group.${group}`)}
            >
              <div className="fl-overline">{t(`forms.pal.group.${group}`)}</div>
              {items.map((item) => (
                <PaletteRow
                  key={item.id}
                  item={item}
                  disabled={disabled}
                  onAdd={() => onAdd(item.id)}
                />
              ))}
            </section>
          );
        })}
        {templates.length > 0 && (
          <section className="fe-pal-group" aria-label={t('forms.pal.group.templates')}>
            <div className="fl-overline">{t('forms.pal.group.templates')}</div>
            {templates.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                className="fe-pal-add fe-pal-tpl"
                disabled={disabled}
                data-testid={`template-${tpl.id}`}
                onClick={() => onTemplate(tpl.id)}
              >
                <span className="fe-pal-tile">
                  <LayoutTemplate size={16} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span className="fe-pal-text">
                  <span className="fe-pal-label">{t(tpl.label)}</span>
                  <span className="fl-meta">{t(tpl.hint)}</span>
                </span>
              </button>
            ))}
          </section>
        )}
        {found.length === 0 && templates.length === 0 && (
          <p className="fe-pal-none">{t('forms.pal.none', { q: query })}</p>
        )}
      </div>
    </aside>
  );
}
