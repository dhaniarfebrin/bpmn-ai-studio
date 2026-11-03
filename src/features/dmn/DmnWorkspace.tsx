import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import {
  ArrowLeft,
  Download,
  Network,
  Plus,
  Redo2,
  Table2,
  TriangleAlert,
  Undo2,
  Upload,
} from 'lucide-react';
import { Popover } from '@/features/forms/Popover';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/i18n';
import { DecisionInfoCard } from './DecisionInfoCard';
import { DecisionList } from './DecisionList';
import { MAX_ISSUES_SHOWN, useDmnIssues, useViewKind, VIEW_ICON } from './dmnHooks';
import { useDmnStore } from './dmnStore';
import './dmn.css';

// dmn-js and its stylesheets load with the first document, not for the empty state.
const DmnEditor = lazy(() => import('./DmnEditor'));
const files = () => import('./dmnFiles');

function Pill({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className="fl-pill" role={label ? 'group' : undefined} aria-label={label}>
      {children}
    </div>
  );
}

const isEditable = (el: HTMLElement | null) =>
  !!el &&
  (el.isContentEditable ||
    /^(input|textarea|select)$/i.test(el.tagName) ||
    !!el.closest('.djs-popup, .dms-context-menu, .cm-editor'));

/**
 * The Decisions workspace: a second mode on the same canvas, like the form workspace. The diagram yields, the
 * top bar hides, the Assistant folds to its pill, and one card holds dmn-js (the diagram of requirements, a
 * decision table, an expression). The cards and pills around it are the app's.
 */
export default function DmnWorkspace() {
  const t = useT();
  const kind = useViewKind();
  const close = useDmnStore((s) => s.closeWorkspace);
  const xml = useDmnStore((s) => s.xml);
  const views = useDmnStore((s) => s.views);
  const activeId = useDmnStore((s) => s.activeId);
  const canUndo = useDmnStore((s) => s.canUndo);
  const canRedo = useDmnStore((s) => s.canRedo);
  const api = useDmnStore((s) => s.api);
  const snapshotCount = useDmnStore((s) => s.snapshotCount);
  const loadError = useDmnStore((s) => s.loadError);
  const saveFailed = useDmnStore((s) => s.saveFailed);
  const graph = useAppStore((s) => s.richGraph);
  const rootRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const storedTarget = useDmnStore((s) => s.target);
  const hasDoc = xml !== null;
  // The process decides the engine; decisions without a process keep the one they were stored for.
  const target = graph?.target ?? storedTarget;

  // The diagram yields: the top bar hides while the workspace has its own clusters. Focus comes back on close.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    document.documentElement.dataset.dmnMode = 'true';
    rootRef.current?.focus();
    return () => {
      delete document.documentElement.dataset.dmnMode;
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      if (isEditable(e.target as HTMLElement | null)) return;
      close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close]);

  // Undo and redo from the keyboard, where a text box does not keep them for its own text.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || document.querySelector('[role="dialog"]')) return;
      if (isEditable(e.target as HTMLElement | null)) return;
      const key = e.key.toLowerCase();
      const store = useDmnStore.getState();
      if (key === 'z' && !e.shiftKey) store.api?.undo();
      else if ((key === 'z' && e.shiftKey) || key === 'y') store.api?.redo();
      else return;
      e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // The Assistant folds to its pill while the workspace is open (a click on "Ask AI" brings it back) and
  // returns when the user is done.
  const assistantFolded = useRef(false);
  useEffect(() => {
    const app = useAppStore.getState();
    if (!app.assistantSheetCollapsed && window.innerWidth >= 1024) {
      assistantFolded.current = true;
      app.setAssistantSheetCollapsed(true);
    }
    return () => {
      if (assistantFolded.current && useAppStore.getState().assistantSheetCollapsed)
        useAppStore.getState().setAssistantSheetCollapsed(false);
    };
  }, []);

  const active = views.find((v) => v.id === activeId);
  const issues = useDmnIssues(graph, views);

  // The decision the "table" half of the switch returns to: the last one open, else the first.
  const [lastId, setLastId] = useState<string | null>(null);
  if (activeId && activeId !== 'drd' && activeId !== lastId) setLastId(activeId);
  const decisionView = views.find((v) => v.id === lastId) ?? views.find((v) => v.type !== 'drd');
  const DecisionIcon = VIEW_ICON[decisionView?.type ?? 'decisionTable'];

  const onFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void files().then((m) => m.importDmnFile(file));
  };
  const newTable = () => void files().then((m) => m.newDecisionTable());
  const exportDmn = () => void files().then((m) => m.exportDmn());
  const undoAi = () => void files().then((m) => m.undoAiChange());

  return (
    <div
      className="dm-root"
      ref={rootRef}
      tabIndex={-1}
      role="region"
      aria-label={t('dmn.ws.region')}
      data-testid="dmn-workspace"
      data-empty={!hasDoc || !!loadError ? '' : undefined}
    >
      <div className="dm-tl">
        <Pill>
          <button type="button" className="fl-btn" onClick={close} title={t('dmn.ws.backTitle')} data-testid="dmn-back">
            <ArrowLeft size={16} strokeWidth={1.75} />
            {t('dmn.ws.back')}
          </button>
          {hasDoc && (
            <>
              <div className="fl-sep" aria-hidden="true" />
              <DecisionList
                views={views}
                active={active}
                onPick={(id) => api?.open(id)}
                onNew={newTable}
                onDeleteAll={() => useDmnStore.getState().setConfirmDelete(true)}
              />
            </>
          )}
        </Pill>
        {hasDoc && (
          <Pill>
            <div className="fl-seg dm-seg" role="group" aria-label={t('dmn.ws.view')}>
              <button type="button" aria-pressed={activeId === 'drd'} data-testid="dmn-view-drd" onClick={() => api?.open('drd')}>
                <Network size={14} strokeWidth={1.75} aria-hidden="true" />
                {t('dmn.ws.drdShort')}
              </button>
              <button
                type="button"
                aria-pressed={!!activeId && activeId !== 'drd'}
                disabled={!decisionView}
                data-testid="dmn-view-decision"
                onClick={() => decisionView && api?.open(decisionView.id)}
              >
                <DecisionIcon size={14} strokeWidth={1.75} aria-hidden="true" />
                {decisionView ? kind(decisionView) : t('dmn.kind.table')}
              </button>
            </div>
          </Pill>
        )}
      </div>

      <div className="dm-tr">
        {issues.length > 0 && (
          <Popover
            className="fl-pill"
            trigger={({ open, toggle }) => (
              <button
                type="button"
                className="fl-chip warn"
                style={{ margin: '0 2px', border: 0, cursor: 'pointer' }}
                aria-haspopup="true"
                aria-expanded={open}
                data-testid="dmn-issues-chip"
                onClick={toggle}
              >
                <TriangleAlert size={14} strokeWidth={1.75} aria-hidden="true" />
                {issues.length === 1 ? t('dmn.issues.one') : t('dmn.issues.other', { n: issues.length })}
              </button>
            )}
          >
            {() => (
              <div className="dm-menu dm-menu-right" role="group" aria-label={t('dmn.info.issues')}>
                {issues.slice(0, MAX_ISSUES_SHOWN).map((issue) => (
                  <div key={issue.key} className="dm-issue" data-severity={issue.severity}>
                    {issue.text}
                  </div>
                ))}
                {issues.length > MAX_ISSUES_SHOWN && (
                  <div className="dm-issue">{t('dmn.issue.more', { n: issues.length - MAX_ISSUES_SHOWN })}</div>
                )}
              </div>
            )}
          </Popover>
        )}
        {snapshotCount > 0 && (
          <Pill>
            <button type="button" className="fl-btn" data-testid="dmn-undo-ai" onClick={undoAi}>
              {t('dmn.ws.undoAi')}
            </button>
          </Pill>
        )}
        {hasDoc && !loadError && (
          <Pill label={t('dmn.ws.history')}>
            <button
              type="button"
              className="fl-btn icon"
              aria-label={t('dmn.ws.undo')}
              title={t('dmn.ws.undo')}
              disabled={!canUndo}
              data-testid="dmn-undo"
              onClick={() => api?.undo()}
            >
              <Undo2 size={16} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              className="fl-btn icon"
              aria-label={t('dmn.ws.redo')}
              title={t('dmn.ws.redo')}
              disabled={!canRedo}
              data-testid="dmn-redo"
              onClick={() => api?.redo()}
            >
              <Redo2 size={16} strokeWidth={1.75} />
            </button>
          </Pill>
        )}
        <Pill>
          <button
            type="button"
            className="fl-btn icon"
            aria-label={t('dmn.ws.import')}
            title={t('dmn.ws.import')}
            data-testid="dmn-import"
            onClick={() => fileRef.current?.click()}
          >
            <Upload size={16} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className="fl-btn icon"
            aria-label={t('dmn.ws.export')}
            title={t('dmn.ws.export')}
            disabled={!hasDoc}
            data-testid="dmn-export"
            onClick={exportDmn}
          >
            <Download size={16} strokeWidth={1.75} />
          </button>
          <input ref={fileRef} type="file" accept=".dmn,application/xml,text/xml" className="hidden" onChange={onFile} aria-label={t('dmn.ws.import')} />
        </Pill>
        <button type="button" className="fl-btn primary dm-done" onClick={close} data-testid="dmn-done">
          {t('dmn.ws.done')}
        </button>
      </div>

      {/* The card holds dmn-js. It has no z-index and no transform, so the bpmn.io watermark inside it stays on
          top and fully visible; nothing of the app overlaps its bottom right corner. */}
      <div className="fl-card dm-card" data-testid="dmn-card">
        {hasDoc && !loadError ? (
          <Suspense fallback={<div className="dm-loading">{t('dmn.ws.loading')}</div>}>
            <DmnEditor />
          </Suspense>
        ) : (
          <div className="dm-empty" data-testid={loadError ? 'dmn-error' : 'dmn-empty'}>
            <span className="dm-tile lg">
              {loadError ? <TriangleAlert size={22} strokeWidth={1.75} aria-hidden="true" /> : <Table2 size={22} strokeWidth={1.75} aria-hidden="true" />}
            </span>
            <b className="fl-title">{loadError ? t('dmn.error.title') : t('dmn.empty.title')}</b>
            <p>{loadError ?? t('dmn.empty.body')}</p>
            <div className="dm-empty-actions">
              {!loadError && (
                <button type="button" className="fl-btn accent" data-testid="dmn-empty-new" onClick={newTable}>
                  <Plus size={16} strokeWidth={1.75} />
                  {t('dmn.empty.create')}
                </button>
              )}
              <button type="button" className="fl-btn dm-outline" onClick={() => fileRef.current?.click()}>
                <Upload size={16} strokeWidth={1.75} />
                {t('dmn.empty.import')}
              </button>
            </div>
          </div>
        )}
      </div>

      {saveFailed && (
        <div className="dm-banner fl-pill" role="alert" data-testid="dmn-save-failed">
          <TriangleAlert size={14} strokeWidth={1.75} aria-hidden="true" />
          {t('dmn.save.failed')}
        </div>
      )}

      {hasDoc && !loadError && (
        <DecisionInfoCard
          active={active}
          views={views}
          graph={graph}
          target={target}
          issues={issues}
          snapshotCount={snapshotCount}
          onOpen={(id) => api?.open(id)}
          onSetId={(id) => api?.setDecisionId(id) ?? false}
          onUndoAi={undoAi}
          onExport={exportDmn}
        />
      )}
    </div>
  );
}
