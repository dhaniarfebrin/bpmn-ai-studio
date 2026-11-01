import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

/** A trigger with a menu under it. Closes on an outside click or Escape; Escape then does not also close the workspace. */
export function Popover({
  trigger,
  children,
  className,
  style,
}: {
  trigger: (state: { open: boolean; toggle: () => void }) => ReactNode;
  children: (close: () => void) => ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);
  return (
    <div ref={ref} className={className} style={{ position: 'relative', ...style }}>
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      {open && children(() => setOpen(false))}
    </div>
  );
}
