import { useMemo, useState } from 'react';
import type { ChangeEvent } from 'react';
import { ChevronDown, CircleHelp } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import type { ExecutionTarget } from '@/lib/bpmnModdle';
import { placeholderItems } from '@/lib/enginePlaceholders';
import { graphTarget } from '@/lib/graphTarget';
import { IssueSection, Notice, NoticeCard } from '@/components/notices';
import { useBpmnModeler, type TargetChangeResult } from './BpmnModelerContext';
import { t, useT } from '@/i18n';

const TARGETS: readonly ExecutionTarget[] = ['none', 'c7', 'c8'];

// Why a change was refused, in the user's words.
function blockedText(result: Extract<TargetChangeResult, { ok: false }>, from: ExecutionTarget): string {
  switch (result.reason) {
    case 'engine-to-engine':
      return t('target.blocked.engineToEngine');
    case 'has-engine-data':
      return t('target.blocked.hasEngineData', { engine: t(from === 'c8' ? 'target.c8' : 'target.c7') });
    case 'busy':
      return t('target.blocked.busy');
    default:
      return t('target.blocked.failed');
  }
}

/**
 * Canvas control for the engine a diagram is written for: None, Camunda 7 or Camunda 8. It also
 * says, in plain words, how many steps got a placeholder so the diagram could be deployed.
 */
export function EngineTarget() {
  useT();
  const { changeTarget, canvasReady } = useBpmnModeler();
  const graph = useAppStore((state) => state.richGraph);
  const pending = useAppStore((state) => state.pendingTarget);
  const assistantBusy = useAppStore((state) => state.assistantBusy);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);

  const current = graph ? graphTarget(graph) : pending;
  const items = useMemo(() => (graph ? placeholderItems(graph) : []), [graph]);

  const onChange = async (event: ChangeEvent<HTMLSelectElement>) => {
    const next = event.target.value as ExecutionTarget;
    setBlocked(null);
    const result = await changeTarget(next);
    if (!result.ok) setBlocked(blockedText(result, current));
  };

  return (
    <>
      <div className="flex items-center gap-2 text-sm" data-testid="engine-target">
        <label htmlFor="engine-target-select" className="text-slate-500">
          {t('target.label')}
        </label>
        <div className="relative">
          <select
            id="engine-target-select"
            value={current}
            disabled={assistantBusy || !canvasReady}
            onChange={(event) => void onChange(event)}
            title={assistantBusy ? t('canvas.lockedWhileBusy') : t(`target.hint.${current}`)}
            className="h-8 appearance-none rounded-lg border border-transparent bg-transparent py-0 pl-2 pr-7 font-medium text-slate-800 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {TARGETS.map((target) => (
              <option key={target} value={target}>
                {t(`target.${target}`)}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
        </div>
        <span title={t('target.help')} aria-label={t('target.help')} className="text-slate-400">
          <CircleHelp className="h-4 w-4" />
        </span>
      </div>

      {blocked && (
        <Notice order={1}>
          <NoticeCard
            tone="error"
            role="alert"
            title={t('target.blocked.title')}
            testId="engine-target-blocked"
            dismissLabel={t('target.blocked.dismiss')}
            onDismiss={() => setBlocked(null)}
          >
            {blocked}
          </NoticeCard>
        </Notice>
      )}

      {items.length > 0 && (
        <Notice slot="issue" order={2}>
          <IssueSection
            testId="placeholder-summary"
            title={items.length === 1 ? t('placeholder.summaryOne') : t('placeholder.summary', { n: items.length })}
          >
            <button
              type="button"
              onClick={() => setListOpen((open) => !open)}
              aria-expanded={listOpen}
              className="mt-0.5 rounded font-medium text-indigo-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              {listOpen ? t('placeholder.hide') : t('placeholder.show')}
            </button>
            {listOpen && (
              <ul className="mt-1 max-h-40 list-disc space-y-0.5 overflow-y-auto pl-4" data-testid="placeholder-list">
                {items.map((item) => (
                  <li key={item.id}>
                    {item.name} ({item.kinds.map((kind) => t(`placeholder.kind.${kind}` as 'placeholder.kind.timer')).join(', ')})
                  </li>
                ))}
              </ul>
            )}
          </IssueSection>
        </Notice>
      )}
    </>
  );
}
