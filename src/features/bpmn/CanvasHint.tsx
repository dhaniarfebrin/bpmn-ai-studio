import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { BLANK_START_EVENT_ID } from '@/lib/constants';
import { useT } from '@/i18n';

// The canvas is blank while it holds nothing but the blank canvas's lone start event. Needs a shape on screen, so
// a diagram still being imported does not flash the hint.
function isBlank(container: Element | null): boolean {
  const ids = [...(container?.querySelectorAll('g.djs-shape') ?? [])].map((el) => el.getAttribute('data-element-id'));
  return ids.length > 0 && ids.every((id) => id === BLANK_START_EVENT_ID);
}

function useBlankCanvas(containerRef: RefObject<Element | null>) {
  const [blank, setBlank] = useState(false);
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let frame = 0;
    const check = () => {
      frame = 0;
      setBlank(isBlank(container));
    };
    const observer = new MutationObserver(() => {
      if (!frame) frame = window.requestAnimationFrame(check);
    });
    observer.observe(container, { childList: true, subtree: true });
    check();
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [containerRef]);
  return blank;
}

/**
 * What the empty canvas says: where the diagram will appear and how to start; while the Assistant draws the first
 * diagram, a small pill says it is working. Both sit in the free canvas between the cards, under the start event
 * that a blank canvas carries.
 */
export function CanvasHint({ containerRef, onImport }: { containerRef: RefObject<Element | null>; onImport: () => void }) {
  const t = useT();
  const blank = useBlankCanvas(containerRef);
  const busy = useAppStore((state) => state.assistantBusy);
  if (!blank) return null;
  if (busy) {
    return (
      <div className="canvas-hint pointer-events-none" data-testid="canvas-hint">
        <div className="fl-pill round canvas-hint-busy" role="status">
          <span className="assistant-spin" aria-hidden="true" />
          {t('canvas.building')}
        </div>
      </div>
    );
  }
  return (
    <div className="canvas-hint pointer-events-none" data-testid="canvas-hint">
      <svg width="168" height="60" viewBox="0 0 168 60" fill="none" stroke="#cbd5e1" strokeWidth="1.6" aria-hidden="true">
        <circle cx="16" cy="30" r="10" />
        <rect x="40" y="16" width="44" height="28" rx="6" />
        <path d="M118 16 132 30 118 44 104 30z" />
        <circle cx="154" cy="30" r="10" strokeWidth="3" />
        <path d="M26 30h12M84 30h18M132 30h10" strokeDasharray="3 3" />
      </svg>
      <p className="canvas-hint-title">{t('canvas.emptyTitle')}</p>
      <p className="canvas-hint-text">
        {t('canvas.emptyBefore')}
        <button type="button" className="canvas-hint-link pointer-events-auto" onClick={onImport}>
          {t('canvas.emptyImport')}
        </button>
      </p>
    </div>
  );
}
