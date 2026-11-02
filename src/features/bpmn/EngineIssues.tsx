import { useAppStore } from '@/store/useAppStore';
import { graphTarget } from '@/lib/graphTarget';
import { IssueSection, Notice } from '@/components/notices';
import { useBpmnModeler } from './BpmnModelerContext';
import { engineIssueText } from './engineIssueText';
import { showEngineIssue } from './showEngineIssue';
import { t, useT } from '@/i18n';

/** Issues shown before "+N more". */
export const MAX_ENGINE_ISSUES_SHOWN = 5;

/**
 * The engine checks of the live canvas (Camunda 7 or 8), one section of the issues card. Errors read as problems, warnings
 * more softly. "Show" goes to the step and its field. The checks only inform: nothing here blocks an export.
 */
export function EngineIssues() {
  useT();
  const { getModeler } = useBpmnModeler();
  const graph = useAppStore((state) => state.richGraph);
  const issues = useAppStore((state) => state.engineReadiness.issues);

  // Advice (info) is left out: it would only nag a lay user.
  const shown = issues.filter((issue) => issue.severity !== 'info');
  if (!graph || graphTarget(graph) === 'none' || shown.length === 0) return null;

  const more = shown.length - MAX_ENGINE_ISSUES_SHOWN;

  return (
    <Notice slot="issue" order={3} count={shown.length} label={shown.length === 1 ? t('engine.issues.chipOne') : t('engine.issues.chip', { n: shown.length })}>
      <IssueSection testId="engine-issues" title={t('engine.issues.title', { n: shown.length })}>
        <ul className="issue-list engine-issues-list" data-testid="engine-issues-list">
          {shown.slice(0, MAX_ENGINE_ISSUES_SHOWN).map((issue, index) => {
            const key = `${issue.elementId}|${issue.rule}|${index}`;
            return (
              <li key={key} data-severity={issue.severity} data-testid="engine-issue">
                <span>{engineIssueText(issue)}</span>{' '}
                <button
                  type="button"
                  className="issue-link"
                  title={t('engine.issues.showTitle')}
                  onClick={() => showEngineIssue(getModeler(), issue)}
                >
                  {t('engine.issues.show')}
                </button>
              </li>
            );
          })}
        </ul>
        {more > 0 && <p className="engine-issues-more">{t('engine.issues.more', { n: more })}</p>}
        <p className="engine-issues-note">{t('engine.issues.note')}</p>
      </IssueSection>
    </Notice>
  );
}
