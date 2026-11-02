import { useMemo, useState } from 'react';
import { Plus, Table2 } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { useBpmnModeler, type GraphPatchResult } from '@/features/bpmn/BpmnModelerContext';
import { useCanvasSelection } from '@/features/forms/useCanvasSelection';
import { linkDecision, linkIssues, multiOutputResult, readLink, unlinkDecision } from '@/lib/dmn/decisionLink';
import { graphTarget } from '@/lib/graphTarget';
import { useT } from '@/i18n';
import { listDecisions, type CatalogDecision } from './decisionCatalog';
import { useDmnStore } from './dmnStore';
import './dmn.css';

const MAPPINGS = ['singleEntry', 'singleResult', 'collectEntries', 'resultList'] as const;
// A variable name: no spaces, no operators (the engine reads it as a name, not an expression).
const VARIABLE = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;

/** Opens the Decisions workspace on one decision. */
function openDecision(id: string) {
  useDmnStore.setState({ focusId: id });
  useDmnStore.getState().openWorkspace();
}

/**
 * The Decision tab of the Properties card, for a selected Business Rule Task: which decision it calls, where the
 * result goes (Camunda 7 and 8), and a way into the Decisions workspace. Links are written by code on the task
 * (decisionLink), through the graph patch action, so the model never touches them.
 */
export function DecisionTab() {
  const t = useT();
  const selection = useCanvasSelection();
  const graph = useAppStore((s) => s.richGraph);
  const assistantBusy = useAppStore((s) => s.assistantBusy);
  const xml = useDmnStore((s) => s.xml);
  const { patchGraph } = useBpmnModeler();
  const decisions = useMemo(() => listDecisions(xml), [xml]);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // A decision waiting for "Replace": the task runs code of its own.
  const [replacing, setReplacing] = useState<string | null>(null);

  const element = graph && selection ? graph.elements.find((e) => e.id === selection.id) : undefined;
  if (!graph) {
    return (
      <div className="ft-pane">
        <p className="ft-hint">{t('dmn.tab.noGraph')}</p>
      </div>
    );
  }
  if (!element || element.type !== 'bpmn:BusinessRuleTask') {
    return (
      <div className="ft-pane">
        <p className="ft-hint">{t('dmn.tab.notSynced')}</p>
      </div>
    );
  }

  const target = graphTarget(graph);
  const taskName = element.name.trim() || element.id;
  const link = readLink(element, target);
  const current = decisions.find((d) => d.id === link?.decisionId);
  const issue = linkIssues(graph, decisions).find((i) => i.elementId === element.id);
  const locked = assistantBusy || pending;

  const report = (result: GraphPatchResult): boolean => {
    if (result.ok) return true;
    setMessage(t(result.reason === 'busy' ? 'dmn.tab.busy' : 'dmn.tab.failed'));
    return false;
  };

  /** Links the task to `decision`; false when it was not (a refusal waits for the user's answer). */
  const apply = async (id: string, options: { decision?: CatalogDecision; replace?: boolean } = {}): Promise<boolean> => {
    const { replace = false } = options;
    setMessage(null);
    const input = { decisionId: id, decision: options.decision ?? decisions.find((d) => d.id === id) };
    const probe = linkDecision(graph, element.id, input, { replaceImplementation: replace });
    if (!probe.ok) {
      if (probe.reason === 'has-implementation') setReplacing(id);
      else setMessage(t('dmn.tab.failed'));
      return false;
    }
    setReplacing(null);
    setPending(true);
    try {
      return report(
        await patchGraph((g) => {
          const result = linkDecision(g, element.id, input, { replaceImplementation: replace });
          return result.ok ? result.graph : g;
        }, t('snapshot.beforeDecision', { name: taskName })),
      );
    } finally {
      setPending(false);
    }
  };

  const unlink = async () => {
    setMessage(null);
    setReplacing(null);
    setPending(true);
    try {
      report(await patchGraph((g) => unlinkDecision(g, element.id), t('snapshot.beforeDecision', { name: taskName })));
    } finally {
      setPending(false);
    }
  };

  const edit = async (fields: { resultVariable?: string; mapping?: string }) => {
    if (!link) return;
    setMessage(null);
    setPending(true);
    try {
      report(
        await patchGraph((g) => {
          const result = linkDecision(g, element.id, { decisionId: link.decisionId, ...fields });
          return result.ok ? result.graph : g;
        }, t('snapshot.beforeDecision', { name: taskName })),
      );
    } finally {
      setPending(false);
    }
  };

  const pick = (id: string) => {
    if (id === (link?.decisionId ?? '')) return;
    if (id === '') void unlink();
    else void apply(id);
  };

  const createNew = async () => {
    setMessage(null);
    const { newDecisionTable } = await import('./dmnFiles');
    const id = await newDecisionTable({ name: element.name.trim() || undefined, open: false });
    if (!id) return;
    const created = listDecisions(useDmnStore.getState().xml).find((d) => d.id === id);
    if (await apply(id, { decision: created })) openDecision(id);
  };

  return (
    <div className="ft-pane" data-testid="decision-tab" data-task={element.id}>
      <div className="ft-head">
        <span className="ft-step" aria-hidden="true">
          <Table2 size={16} strokeWidth={1.75} />
        </span>
        <div className="ft-head-text">
          <span className="fl-title">{taskName}</span>
          <span className="fl-meta">{t('dmn.tab.kind')}</span>
        </div>
      </div>

      {message && (
        <div className="ft-banner" data-tone="error" role="alert">
          {message}
        </div>
      )}
      {replacing && (
        <div className="ft-banner" data-tone="warn" role="alert" data-testid="decision-replace">
          <span>{t('dmn.tab.replace.body')}</span>
          <span className="dt-actions">
            <button type="button" className="fl-btn" onClick={() => setReplacing(null)}>
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="fl-btn accent"
              data-testid="decision-replace-confirm"
              disabled={locked}
              onClick={() => void apply(replacing, { replace: true })}
            >
              {t('dmn.tab.replace.confirm')}
            </button>
          </span>
        </div>
      )}
      {issue?.code === 'dangling' && (
        <div className="ft-banner" data-tone="warn" role="status" data-testid="decision-dangling">
          {t('dmn.issue.dangling', { name: taskName, decision: issue.decisionId ?? '' })}
        </div>
      )}

      {decisions.length === 0 && !link ? (
        <div className="ft-empty fl-nested" data-testid="decision-empty">
          <b className="fl-title">{t('dmn.tab.empty.title')}</b>
          <p>{t('dmn.tab.empty.body')}</p>
          <button type="button" className="fl-btn accent" disabled={locked} data-testid="decision-new" onClick={() => void createNew()}>
            <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
            {t('dmn.tab.new')}
          </button>
        </div>
      ) : (
        <>
          <div className="dt-field">
            <label className="fl-overline" htmlFor="decision-select">
              {t('dmn.tab.field.decision')}
            </label>
            <select
              id="decision-select"
              className="fe-input fe-select"
              value={link?.decisionId ?? ''}
              disabled={locked}
              data-testid="decision-select"
              onChange={(e) => pick(e.target.value)}
            >
              {!link && <option value="">{t('dmn.tab.choose')}</option>}
              {decisions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name || d.id}
                </option>
              ))}
              {link && !current && <option value={link.decisionId}>{t('dmn.tab.missing', { id: link.decisionId })}</option>}
              {link && <option value="">{t('dmn.tab.none')}</option>}
            </select>
            {current && <span className="fl-meta dt-meta">{meta(current, t)}</span>}
            {!link && issue?.code === 'unlinked' && <span className="fl-meta dt-meta">{t('dmn.issue.unlinked', { name: taskName })}</span>}
          </div>

          {link && target === 'none' && <p className="ft-hint">{t('dmn.tab.noEngine')}</p>}
          {link && target !== 'none' && (
            <ResultField
              // The field starts over for another task or another link.
              key={`${element.id}:${link.decisionId}:${link.resultVariable ?? ''}`}
              value={link.resultVariable ?? ''}
              disabled={locked}
              multi={multiOutputResult(current)}
              onCommit={(resultVariable) => void edit({ resultVariable })}
            />
          )}
          {link && target === 'c7' && (
            <div className="dt-field">
              <label className="fl-overline" htmlFor="decision-mapping">
                {t('dmn.tab.mapping')}
              </label>
              <select
                id="decision-mapping"
                className="fe-input fe-select mono"
                value={link.mapping ?? ''}
                disabled={locked}
                data-testid="decision-mapping"
                onChange={(e) => void edit({ mapping: e.target.value })}
              >
                {!link.mapping && <option value="">—</option>}
                {link.mapping && !(MAPPINGS as readonly string[]).includes(link.mapping) && (
                  <option value={link.mapping}>{link.mapping}</option>
                )}
                {MAPPINGS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <span className="fl-meta dt-meta">{t('dmn.tab.mapping.hint')}</span>
            </div>
          )}

          <div className="ft-actions dt-footer">
            {current && (
              <button type="button" className="fl-btn primary ft-btn-wide" data-testid="decision-open" onClick={() => openDecision(current.id)}>
                {t('dmn.tab.open')}
              </button>
            )}
            <button type="button" className="fl-btn ft-btn-wide" disabled={locked} data-testid="decision-new" onClick={() => void createNew()}>
              <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
              {t('dmn.tab.new')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function meta(decision: CatalogDecision, t: ReturnType<typeof useT>): string {
  if (decision.logic === 'table') {
    const rules = decision.rules === 1 ? t('dmn.list.rules.one') : t('dmn.list.rules', { n: decision.rules ?? 0 });
    return `${t('dmn.kind.table')} · ${rules} · ${decision.table?.hitPolicy ?? ''}`.replace(/ · $/, '');
  }
  return decision.logic === 'literal' ? t('dmn.kind.literal') : t('dmn.kind.boxed');
}

/** The result variable: saved on Enter or when the field loses focus; Escape puts the stored name back. */
function ResultField({
  value,
  disabled,
  multi,
  onCommit,
}: {
  value: string;
  disabled: boolean;
  multi?: { list: boolean; outputs: string[] };
  onCommit: (name: string) => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState(value);
  const name = draft.trim();
  const invalid = name === '' || !VARIABLE.test(name);
  const commit = () => {
    if (name === value) return;
    if (invalid) setDraft(value);
    else onCommit(name);
  };
  return (
    <div className="dt-field">
      <label className="fl-overline" htmlFor="decision-result">
        {t('dmn.tab.result')}
      </label>
      <input
        id="decision-result"
        className="fe-input mono"
        value={draft}
        disabled={disabled}
        spellCheck={false}
        aria-invalid={draft !== value && invalid}
        data-testid="decision-result"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') setDraft(value);
        }}
      />
      <span className="fl-meta dt-meta">{t('dmn.tab.result.hint')}</span>
      {multi && (
        <span className="fl-meta dt-meta" data-testid="decision-result-multi">
          {t(multi.list ? 'dmn.tab.result.multiList' : 'dmn.tab.result.multi', { outputs: multi.outputs.join(', ') })}
        </span>
      )}
    </div>
  );
}
