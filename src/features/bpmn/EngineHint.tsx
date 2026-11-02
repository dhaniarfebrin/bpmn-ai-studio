import { useState } from 'react';
import { useAppStore } from '@/store/useAppStore';
import type { ExecutionTarget } from '@/lib/bpmnModdle';
import { graphTarget } from '@/lib/graphTarget';
import { useBpmnModeler } from './BpmnModelerContext';
import { blockedText } from './engineBlocked';
import { t, useT } from '@/i18n';

const ENGINES: readonly ExecutionTarget[] = ['c7', 'c8'];

/**
 * Sits under the Properties tab while the diagram has no engine: the panel shows only the plain BPMN settings, so this
 * says why and offers the two engines. Hidden once an engine is set or no diagram exists.
 */
export function EngineHint() {
  useT();
  const { changeTarget, canvasReady } = useBpmnModeler();
  const graph = useAppStore((state) => state.richGraph);
  const assistantBusy = useAppStore((state) => state.assistantBusy);
  const [blocked, setBlocked] = useState<string | null>(null);

  if (!graph || graphTarget(graph) !== 'none') return null;

  const choose = async (target: ExecutionTarget) => {
    setBlocked(null);
    const result = await changeTarget(target);
    if (!result.ok) setBlocked(blockedText(result, 'none', graph));
  };

  return (
    <div className="engine-hint" data-testid="engine-hint">
      <p className="ft-hint">{t('engineHint.text')}</p>
      <div className="engine-hint-actions">
        {ENGINES.map((target) => (
          <button
            key={target}
            type="button"
            className="fl-btn"
            disabled={assistantBusy || !canvasReady}
            title={assistantBusy ? t('canvas.lockedWhileBusy') : t(`target.hint.${target}`)}
            onClick={() => void choose(target)}
          >
            {t(`target.${target}`)}
          </button>
        ))}
      </div>
      {blocked && (
        <p className="ft-hint engine-hint-blocked" role="alert" data-testid="engine-hint-blocked">
          {blocked}
        </p>
      )}
    </div>
  );
}
