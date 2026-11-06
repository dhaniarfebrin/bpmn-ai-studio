import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/i18n';
import type { MessageKey } from '@/i18n';
import { useFormsStore } from './formsStore';
import { useTaskRows } from './taskRows';
import { useWalkCanvas } from './useWalkCanvas';
import { useWalkthrough } from './useWalkthrough';
import { WalkStepBody } from './WalkStepBody';
import './forms.css';

const NARROW_PX = 900;
const TYPING = /^(input|textarea|select)$/i;

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => window.innerWidth < NARROW_PX);
  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < NARROW_PX);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return narrow;
}

/**
 * The presenter view: the diagram stays on screen with the current step lit, and one card walks through it. Each User
 * Task shows its form filled with sample data, a decision follows the values, and what one form collected shows in the
 * next. It hides the editing chrome, never calls a model, and changes nothing in the diagram or the stored forms.
 */
export default function Walkthrough() {
  const t = useT();
  const walk = useWalkthrough();
  const { steps, index, step } = walk;
  const graph = useAppStore((s) => s.richGraph);
  const forms = useFormsStore((s) => s.forms);
  const close = useFormsStore((s) => s.closeWalk);
  const { ctx } = useTaskRows();
  const rootRef = useRef<HTMLDivElement>(null);
  const narrow = useNarrow();
  const taskName = useMemo(() => (id: string) => ctx?.byId.get(id)?.name, [ctx]);
  useWalkCanvas(steps, index);

  // The editing chrome hides while presenting. Focus comes back where it was on close.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    document.documentElement.dataset.walkMode = 'true';
    rootRef.current?.focus();
    return () => {
      delete document.documentElement.dataset.walkMode;
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  // Left and right walk, Escape leaves. Keys that would edit the diagram do nothing while presenting.
  const goRef = useRef(walk.go);
  useEffect(() => {
    goRef.current = walk.go;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.isContentEditable || TYPING.test(el.tagName));
      const plain = !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      } else if (plain && !typing && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
        e.preventDefault();
        e.stopPropagation();
        goRef.current(e.key === 'ArrowRight' ? 1 : -1);
      } else if (
        !typing &&
        (e.metaKey || e.ctrlKey || e.key === 'Delete' || e.key === 'Backspace')
      ) {
        e.stopPropagation();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [close]);

  // The walkthrough ends with the diagram it was walking.
  useEffect(() => {
    if (!graph) close();
  }, [graph, close]);

  if (!graph) return null;
  const lane = step?.laneId ? graph.lanes?.find((l) => l.id === step.laneId)?.name : undefined;
  const pool =
    step?.poolId && (graph.pools?.length ?? 0) > 1
      ? graph.pools?.find((p) => p.id === step.poolId)?.name
      : undefined;
  const kindLabel = step ? t(`forms.walk.kind.${step.kind}` as MessageKey) : '';
  const title = step?.name || kindLabel;

  return (
    <div
      className="wk-root"
      ref={rootRef}
      tabIndex={-1}
      role="region"
      aria-label={t('forms.walk.region')}
      data-testid="walkthrough"
    >
      <div className="wk-tl" data-chrome="top">
        <div className="fl-pill">
          <button
            type="button"
            className="fl-btn"
            onClick={close}
            title={t('forms.walk.exit.title')}
            data-testid="walk-exit"
          >
            <X size={16} strokeWidth={1.75} />
            {t('forms.walk.exit')}
          </button>
          <div className="fl-sep" aria-hidden="true" />
          <button
            type="button"
            className="fl-btn icon"
            aria-label={t('forms.walk.prev')}
            title={t('forms.walk.prev')}
            disabled={index === 0}
            data-testid="walk-prev"
            onClick={() => walk.go(-1)}
          >
            <ChevronLeft size={16} strokeWidth={1.75} />
          </button>
          <span className="wk-pos" data-testid="walk-position">
            {steps.length > 0 ? t('forms.walk.stepOf', { n: index + 1, total: steps.length }) : ''}
          </span>
          <button
            type="button"
            className="fl-btn icon"
            aria-label={t('forms.walk.next')}
            title={t('forms.walk.next')}
            disabled={index >= steps.length - 1}
            data-testid="walk-next"
            onClick={() => walk.go(1)}
          >
            <ChevronRight size={16} strokeWidth={1.75} />
          </button>
        </div>
        {steps.length > 1 && (
          <nav className="wk-trail fl-pill" aria-label={t('forms.walk.trail')}>
            {steps.map((s, i) => (
              <button
                key={s.id}
                type="button"
                className="wk-dot"
                data-state={i === index ? 'current' : i < index ? 'done' : 'todo'}
                data-kind={s.kind}
                aria-label={t('forms.walk.trailStep', { n: i + 1, name: s.name || s.id })}
                aria-current={i === index ? 'step' : undefined}
                title={s.name || s.id}
                onClick={() => walk.goTo(i)}
              />
            ))}
          </nav>
        )}
      </div>

      <aside
        className="wk-card fl-card"
        data-chrome={narrow ? 'bottom' : 'right'}
        data-testid="walk-card"
        data-kind={step?.kind}
        data-step={step?.id}
        aria-label={title}
      >
        {step ? (
          <>
            <header className="wk-head">
              <span className="fw-step" aria-hidden="true">
                {index + 1}
              </span>
              <div className="wk-head-text">
                <span className="fl-overline" data-testid="walk-kind">
                  {kindLabel}
                </span>
                <h2 className="fl-title" data-testid="walk-title">
                  {title}
                </h2>
                {(pool || lane) && (
                  <span className="fl-meta" data-testid="walk-lane">
                    {[pool, lane].filter(Boolean).join(' / ')}
                  </span>
                )}
              </div>
            </header>
            <div className="wk-body" data-testid="walk-body">
              <WalkStepBody
                walk={walk}
                step={step}
                graph={graph}
                forms={forms}
                taskName={taskName}
              />
            </div>
            <footer className="wk-foot fl-meta">{t('forms.walk.keys')}</footer>
          </>
        ) : (
          <p className="wk-body fl-meta">{t('forms.walk.empty')}</p>
        )}
      </aside>

      <p className="sr-only" role="status" aria-live="polite">
        {step ? t('forms.walk.announce', { n: index + 1, total: steps.length, name: title }) : ''}
      </p>
    </div>
  );
}
