import { RotateCcw, Sparkles } from 'lucide-react';
import type { FormSpec } from '@/lib/forms/formSpec';
import type { RichGraph } from '@/lib/richGraphSchema';
import { t, useT } from '@/i18n';
import { FormPreview } from './FormPreview';
import { formatValue } from './walkFormat';
import { collectedRows, type WalkResult, type WalkStep } from './walkPath';
import type { Walkthrough } from './useWalkthrough';

interface BodyProps {
  walk: Walkthrough;
  step: WalkStep;
  graph: RichGraph;
  forms: Readonly<Record<string, FormSpec>>;
  taskName: (id: string) => string | undefined;
}

function FormStep({ walk, step, forms, taskName }: BodyProps) {
  const form = forms[step.id];
  if (!form)
    return (
      <div className="wk-note fl-nested" data-testid="walk-no-form">
        <b className="fl-title">{t('forms.walk.noForm.title')}</b>
        <p>{t('forms.walk.noForm.body')}</p>
      </div>
    );
  return (
    <>
      <div className="wk-sample">
        <span className="fl-chip ai">
          <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />
          {t('forms.walk.sample')}
        </span>
        <span className="fl-meta">{t('forms.walk.sample.hint')}</span>
        {walk.hasEdits(step.id) && (
          <button
            type="button"
            className="fl-btn"
            data-testid="walk-reset"
            onClick={() => walk.resetSample(step.id)}
          >
            <RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" />
            {t('forms.walk.resetSample')}
          </button>
        )}
      </div>
      <FormPreview
        key={step.id}
        form={form}
        compact
        head
        footer={false}
        taskName={taskName}
        values={walk.walk.values[step.id]}
        onValuesChange={(values) => walk.edit(step.id, values)}
      />
    </>
  );
}

function DecisionStep({ walk, step }: BodyProps) {
  const decision = step.decision;
  if (!decision) return null;
  const because =
    decision.reason === 'field' && decision.field
      ? t('forms.walk.because.field', {
          field: decision.field.label,
          value: formatValue(undefined, decision.field.value),
        })
      : t(`forms.walk.because.${decision.reason}` as const);
  return (
    <>
      <p className="wk-lead">{t('forms.walk.decision.body')}</p>
      <div className="wk-branches" role="group" aria-label={t('forms.walk.choose')}>
        {decision.branches.map((b) => (
          <button
            key={b.flowId}
            type="button"
            className="wk-branch"
            aria-pressed={b.flowId === decision.chosen}
            data-testid="walk-branch"
            onClick={() => walk.choose(step.id, b.flowId)}
          >
            <b>{b.label || b.targetName}</b>
            <span>{t('forms.walk.branch.to', { name: b.targetName })}</span>
          </button>
        ))}
      </div>
      <p className="wk-because" data-testid="walk-because" data-reason={decision.reason}>
        {because}
      </p>
    </>
  );
}

function Boundaries({ walk, step }: BodyProps) {
  const list = step.boundaries;
  if (!list?.length) return null;
  return (
    <div className="wk-boundaries">
      <h3 className="wk-sub">{t('forms.walk.boundary.title')}</h3>
      <div className="wk-branches" role="group" aria-label={t('forms.walk.boundary.title')}>
        {list.map((b) => (
          <button
            key={b.id}
            type="button"
            className="wk-branch"
            aria-pressed={b.taken}
            data-testid="walk-boundary"
            onClick={() => walk.takeBoundary(step.id, b.taken ? null : b.id)}
          >
            <b>{b.name || b.eventDefinition || b.id}</b>
            <span>
              {t(b.interrupting ? 'forms.walk.boundary.stops' : 'forms.walk.boundary.continues')}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function EndStep({ walk, forms, loopBack }: BodyProps & { loopBack?: WalkResult['loopBack'] }) {
  const rows = collectedRows(walk.steps, forms, walk.walk.values);
  return (
    <>
      <p className="wk-lead" data-testid={loopBack ? 'walk-loop-back' : undefined}>
        {loopBack ? t('forms.walk.end.loop', { name: loopBack.name || loopBack.id }) : t('forms.walk.end.title')}
      </p>
      <h3 className="wk-sub">{t('forms.walk.end.collected')}</h3>
      {rows.length === 0 ? (
        <p className="fl-meta">{t('forms.walk.end.none')}</p>
      ) : (
        <dl className="wk-data" data-testid="walk-collected">
          {rows.map((r) => (
            <div key={r.key}>
              <dt>{r.label}</dt>
              <dd>
                {formatValue(
                  forms[r.taskId]?.fields.find((f) => f.key === r.key),
                  r.value
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {walk.walk.unwalked.length > 0 && (
        <>
          <h3 className="wk-sub">{t('forms.walk.unwalked.title')}</h3>
          <p className="fl-meta">{t('forms.walk.unwalked.hint')}</p>
          <ul className="wk-unwalked" data-testid="walk-unwalked">
            {walk.walk.unwalked.map((u) => (
              <li key={u.id}>{u.name || u.id}</li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

/** What the presenter card shows for one step. */
export function WalkStepBody(props: BodyProps) {
  useT();
  const { step, walk } = props;
  // A loop ends the walk on a step that is not an end event: show where it goes back to and what was collected.
  const loopBack = walk.walk.loopBack && step.id === walk.steps.at(-1)?.id ? walk.walk.loopBack : undefined;
  return (
    <>
      <StepBody {...props} />
      {loopBack && <EndStep {...props} loopBack={loopBack} />}
      {step.kind !== 'decision' && step.kind !== 'end' && <Boundaries {...props} />}
    </>
  );
}

function StepBody(props: BodyProps) {
  const { step, graph, walk } = props;
  switch (step.kind) {
    case 'form':
      return <FormStep {...props} />;
    case 'decision':
      return <DecisionStep {...props} />;
    case 'end':
      return <EndStep {...props} />;
    case 'start': {
      const next = walk.steps[1];
      return (
        <>
          <p className="wk-lead">{t('forms.walk.start.body')}</p>
          {graph.process.goal && <p className="wk-goal">{graph.process.goal}</p>}
          {next && <p className="fl-meta">{t('forms.walk.start.next', { name: next.name })}</p>}
        </>
      );
    }
    default:
      return <p className="wk-lead">{t('forms.walk.auto.body')}</p>;
  }
}
