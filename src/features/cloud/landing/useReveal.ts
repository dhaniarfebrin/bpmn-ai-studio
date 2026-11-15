import { useLayoutEffect, type RefObject } from 'react';

/**
 * Fades `[data-reveal]` elements up as they scroll into view. Does nothing without IntersectionObserver
 * (jsdom, old browsers) or under prefers-reduced-motion. The helper classes are dropped after the
 * transition so hover transitions on the same element work normally.
 */
export function useReveal(root: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const host = root.current;
    if (!host || typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const timers: number[] = [];
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target as HTMLElement;
          io.unobserve(el);
          el.classList.add('landing-in');
          timers.push(
            window.setTimeout(() => {
              el.classList.remove('landing-reveal', 'landing-in');
              el.style.removeProperty('--reveal-delay');
            }, 1000),
          );
        }
      },
      { threshold: 0.12 },
    );
    const groups = new Map<string, number>();
    host.querySelectorAll<HTMLElement>('[data-reveal]').forEach((el) => {
      const group = el.dataset.reveal || 'x';
      const n = groups.get(group) ?? 0;
      groups.set(group, n + 1);
      el.classList.add('landing-reveal');
      el.style.setProperty('--reveal-delay', `${(n % 4) * 0.08}s`);
      io.observe(el);
    });
    return () => {
      io.disconnect();
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [root]);
}
