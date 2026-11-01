import { useState } from 'react';
import { Check, Download, Link2, Pencil, X } from 'lucide-react';
import type { RichGraph } from '@/lib/richGraphSchema';
import { useT } from '@/i18n';
import { checkDecisionId, decisionUsers } from './decisionUsage';
import { useDmnStore, type DmnViewItem } from './dmnStore';
import { MAX_ISSUES_SHOWN, useViewKind, VIEW_ICON, type DmnIssueItem } from './dmnHooks';

/** One issue of the list, with its severity on the element for the styling. */
export function IssueLine({ issue }: { issue: DmnIssueItem }) {
  return (
    <li className="dm-issue-line" data-severity={issue.severity}>
      {issue.text}
    </li>
  );
}

interface Props {
  active: DmnViewItem | undefined;
  views: DmnViewItem[];
  graph: RichGraph | null;
  target: 'none' | 'c7' | 'c8';
  issues: DmnIssueItem[];
  snapshotCount: number;
  onOpen: (id: string) => void;
  onSetId: (id: string) => boolean;
  onUndoAi: () => void;
  onExport: () => void;
}

/** The right card of the workspace: what the open decision is, who uses it, and what needs a look. */
export function DecisionInfoCard({
  active,
  views,
  graph,
  target,
  issues,
  snapshotCount,
  onOpen,
  onSetId,
  onUndoAi,
  onExport,
}: Props) {
  const t = useT();
  const kind = useViewKind();
  const xml = useDmnStore((s) => s.xml);
  const isDecision = !!active && (active.type === 'decisionTable' || active.type === 'literalExpression');
  const Icon = VIEW_ICON[active?.type ?? 'drd'];
  const decisions = views.filter((v) => v.type !== 'drd');
  const users = isDecision && active ? decisionUsers(graph, active.id) : [];

  return (
    <aside className="fl-card dm-info" role="region" aria-label={t('dmn.info.region')} data-testid="dmn-info">
      <div className="dm-info-head">
        <span className="dm-tile">
          <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <div style={{ minWidth: 0 }}>
          <div className="fl-meta" style={{ fontSize: 11.5 }}>
            {isDecision ? t('dmn.info.decision') : t('dmn.info.drd')}
          </div>
          <div className="fl-title dm-info-title" style={{ lineHeight: 1.3 }}>
            {isDecision && active ? active.name || active.id : t('dmn.ws.drd')}
          </div>
        </div>
      </div>
      <div className="dm-info-body">
        {isDecision && active ? (
          <section className="dm-sec">
            <h3>{t('dmn.info.details')}</h3>
            <dl className="dm-facts">
              <dt>{t('dmn.info.type')}</dt>
              <dd>{kind(active)}</dd>
              {active.type === 'decisionTable' && (
                <>
                  <dt>{t('dmn.info.hitPolicy')}</dt>
                  <dd>{active.hitPolicy}</dd>
                  <dt>{t('dmn.info.rules')}</dt>
                  <dd>{active.rules ?? 0}</dd>
                </>
              )}
              <dt>{t('target.label')}</dt>
              <dd>{t(`target.${target}`)}</dd>
              <dt>{t('dmn.info.id')}</dt>
              <dd>
                <IdField
                  // A new decision starts the editor over.
                  key={active.id}
                  id={active.id}
                  xml={xml ?? ''}
                  users={users.map((u) => u.name)}
                  onSet={onSetId}
                />
              </dd>
            </dl>
          </section>
        ) : (
          <section className="dm-sec">
            <h3>{t('dmn.list.decisionsLabel')}</h3>
            {decisions.length === 0 ? (
              <p>{t('dmn.info.none')}</p>
            ) : (
              <ul className="dm-links">
                {decisions.map((view) => {
                  const ViewIcon = VIEW_ICON[view.type];
                  return (
                    <li key={view.id}>
                      <button type="button" className="dm-link" onClick={() => onOpen(view.id)}>
                        <ViewIcon size={14} strokeWidth={1.75} aria-hidden="true" />
                        <span>{view.name || view.id}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
        {isDecision && (
          <section className="dm-sec" data-testid="dmn-used-by">
            <h3>{t('dmn.info.usedBy')}</h3>
            {users.length === 0 ? (
              <p>{graph ? t('dmn.info.unused') : t('dmn.info.noProcess')}</p>
            ) : (
              <ul className="dm-links">
                {users.map((user) => (
                  <li key={user.id} className="dm-user">
                    <Link2 size={14} strokeWidth={1.75} aria-hidden="true" />
                    <span>{user.name}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        <section className="dm-sec" data-testid="dmn-issues">
          <h3>{t('dmn.info.issues')}</h3>
          {issues.length === 0 ? (
            <p>{t('dmn.info.noIssues')}</p>
          ) : (
            <ul>
              {issues.slice(0, MAX_ISSUES_SHOWN).map((issue) => (
                <IssueLine key={issue.key} issue={issue} />
              ))}
              {issues.length > MAX_ISSUES_SHOWN && <li>{t('dmn.issue.more', { n: issues.length - MAX_ISSUES_SHOWN })}</li>}
            </ul>
          )}
        </section>
        <section className="dm-sec">
          <h3>{t('dmn.info.actions')}</h3>
          <button type="button" className="fl-btn dm-action" onClick={onExport}>
            <Download size={16} strokeWidth={1.75} aria-hidden="true" />
            {t('dmn.ws.export')}
          </button>
          {snapshotCount > 0 && (
            <button type="button" className="fl-btn dm-action" onClick={onUndoAi}>
              {t('dmn.ws.undoAi')}
            </button>
          )}
        </section>
      </div>
    </aside>
  );
}

/**
 * The id of the open decision: shown as code, with a pencil that opens a field. A decision that tasks link to asks
 * first; the links are not rewritten (they would point to a missing decision).
 */
function IdField({
  id,
  xml,
  users,
  onSet,
}: {
  id: string;
  xml: string;
  users: string[];
  onSet: (id: string) => boolean;
}) {
  const t = useT();
  const [draft, setDraft] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const check = draft === null ? 'ok' : draft.trim() === id ? 'same' : checkDecisionId(xml, id, draft);

  const apply = () => {
    if (draft !== null && check === 'ok' && onSet(draft.trim())) setDraft(null);
    setConfirming(false);
  };
  const submit = () => {
    if (check !== 'ok') return;
    if (users.length > 0 && !confirming) setConfirming(true);
    else apply();
  };

  if (draft === null) {
    return (
      <span className="dm-id">
        <code data-testid="dmn-id">{id}</code>
        <button
          type="button"
          className="fl-btn icon dm-mini"
          aria-label={t('dmn.info.idEdit')}
          title={t('dmn.info.idEdit')}
          data-testid="dmn-id-edit"
          onClick={() => setDraft(id)}
        >
          <Pencil size={13} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </span>
    );
  }
  return (
    <div className="dm-id-edit">
      <div className="fl-input dm-id-input" data-invalid={check === 'invalid' || check === 'taken' || check === 'empty'}>
        <input
          autoFocus
          value={draft}
          aria-label={t('dmn.info.id')}
          aria-invalid={check === 'invalid' || check === 'taken' || check === 'empty'}
          data-testid="dmn-id-input"
          spellCheck={false}
          onChange={(e) => {
            setDraft(e.target.value);
            setConfirming(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
            if (e.key === 'Escape') {
              e.stopPropagation();
              setDraft(null);
              setConfirming(false);
            }
          }}
        />
        <button
          type="button"
          className="fl-btn icon dm-mini"
          aria-label={t('common.save')}
          disabled={check !== 'ok'}
          data-testid="dmn-id-save"
          onClick={submit}
        >
          <Check size={14} strokeWidth={1.75} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="fl-btn icon dm-mini"
          aria-label={t('common.cancel')}
          onClick={() => {
            setDraft(null);
            setConfirming(false);
          }}
        >
          <X size={14} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
      {(check === 'invalid' || check === 'taken' || check === 'empty') && (
        <p className="dm-id-error" role="alert">
          {t(check === 'taken' ? 'dmn.info.idTaken' : 'dmn.info.idInvalid')}
        </p>
      )}
      {confirming && (
        <div className="dm-warn" role="alert" data-testid="dmn-id-confirm">
          <p>
            {t(users.length === 1 ? 'dmn.info.idUsed.one' : 'dmn.info.idUsed', {
              n: users.length,
              names: users.join(', '),
            })}
          </p>
          <div className="dm-warn-actions">
            <button type="button" className="fl-btn" onClick={() => setConfirming(false)}>
              {t('common.cancel')}
            </button>
            <button type="button" className="fl-btn accent" data-testid="dmn-id-confirm-yes" onClick={apply}>
              {t('dmn.info.idChange')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
