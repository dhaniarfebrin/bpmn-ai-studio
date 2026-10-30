import { createContext, useContext, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

// Where the notice stack lives. undefined: no provider (unit tests), so a notice renders inline.
const NoticeSlotContext = createContext<HTMLElement | null | undefined>(undefined);
const SetNoticeSlotContext = createContext<(slot: HTMLElement | null) => void>(() => {});

export function NoticeProvider({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <SetNoticeSlotContext.Provider value={setSlot}>
      <NoticeSlotContext.Provider value={slot}>{children}</NoticeSlotContext.Provider>
    </SetNoticeSlotContext.Provider>
  );
}

/** The one column that holds every banner, toast and placeholder summary, top centre of the canvas. */
export function NoticeSlot() {
  const setSlot = useContext(SetNoticeSlotContext);
  return (
    <div
      ref={setSlot}
      className="pointer-events-none flex max-h-[45%] flex-none flex-col items-center gap-2 overflow-y-auto p-0.5"
      data-testid="notice-stack"
    />
  );
}

/** Puts a notice into the stack; `order` ranks it (lower first), whatever order the owners mount in. */
export function Notice({ order, children }: { order: number; children: ReactNode }) {
  const slot = useContext(NoticeSlotContext);
  if (slot === undefined) return <>{children}</>;
  if (slot === null) return null;
  return createPortal(
    <div className="pointer-events-auto w-full max-w-[520px] shrink-0" style={{ order }}>
      {children}
    </div>,
    slot,
  );
}
