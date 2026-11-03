import { ChevronDown, Network, Plus, Trash2 } from 'lucide-react';
import { Popover } from '@/features/forms/Popover';
import { useT } from '@/i18n';
import type { DmnViewItem } from './dmnStore';
import { useViewKind, useViewMeta, VIEW_ICON } from './dmnHooks';

interface Props {
  views: DmnViewItem[];
  active: DmnViewItem | undefined;
  onPick: (id: string) => void;
  onNew: () => void;
  onDeleteAll: () => void;
}

/** The picker in the top-left pill: the diagram of requirements, every decision, and "New decision table". */
export function DecisionList({ views, active, onPick, onNew, onDeleteAll }: Props) {
  const t = useT();
  const kind = useViewKind();
  const meta = useViewMeta();
  const drd = views.find((v) => v.type === 'drd');
  const decisions = views.filter((v) => v.type !== 'drd');
  const Icon = VIEW_ICON[active?.type ?? 'drd'];
  const count = decisions.length;
  const title = !active || active.type === 'drd' ? t('dmn.ws.drd') : active.name || active.id;
  const sub =
    !active || active.type === 'drd'
      ? t(count === 1 ? 'dmn.list.decisions.one' : 'dmn.list.decisions', { n: count })
      : kind(active);

  return (
    <Popover
      trigger={({ open, toggle }) => (
        <button
          type="button"
          className="fl-btn dm-pick"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={t('dmn.ws.pick')}
          data-testid="dmn-picker"
          onClick={toggle}
        >
          <span className="dm-tile sm">
            <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
          </span>
          <span className="dm-pick-text">
            <b data-testid="dmn-picker-name">{title}</b>
            <span>{sub}</span>
          </span>
          <ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" />
        </button>
      )}
    >
      {(close) => (
        <div className="dm-menu" role="listbox" aria-label={t('dmn.ws.pick')}>
          {drd && (
            <button
              type="button"
              role="option"
              aria-selected={active?.id === 'drd'}
              aria-current={active?.id === 'drd'}
              onClick={() => {
                onPick('drd');
                close();
              }}
            >
              <span className="dm-tile sm">
                <Network size={14} strokeWidth={1.75} aria-hidden="true" />
              </span>
              <span className="dm-menu-text">
                {t('dmn.ws.drd')}
                <span>{t(count === 1 ? 'dmn.list.decisions.one' : 'dmn.list.decisions', { n: count })}</span>
              </span>
            </button>
          )}
          {decisions.length > 0 && <div className="dm-menu-label fl-overline">{t('dmn.list.decisionsLabel')}</div>}
          {decisions.map((view) => {
            const ViewIcon = VIEW_ICON[view.type];
            return (
              <button
                key={view.id}
                type="button"
                role="option"
                aria-selected={active?.id === view.id}
                aria-current={active?.id === view.id}
                onClick={() => {
                  onPick(view.id);
                  close();
                }}
              >
                <span className="dm-tile sm">
                  <ViewIcon size={14} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span className="dm-menu-text">
                  {view.name || view.id}
                  <span>{meta(view)}</span>
                </span>
              </button>
            );
          })}
          <div className="dm-menu-sep" aria-hidden="true" />
          <button
            type="button"
            className="dm-menu-new"
            data-testid="dmn-new"
            onClick={() => {
              onNew();
              close();
            }}
          >
            <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
            {t('dmn.list.new')}
          </button>
          {count > 0 && (
            <button
              type="button"
              className="dm-menu-danger"
              data-testid="dmn-delete-all"
              onClick={() => {
                onDeleteAll();
                close();
              }}
            >
              <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />
              {t('dmn.list.deleteAll')}
            </button>
          )}
        </div>
      )}
    </Popover>
  );
}
