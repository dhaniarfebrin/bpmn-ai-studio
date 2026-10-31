import type { ReactNode } from 'react';
import { NoticeSlot } from '@/components/notices';
import { useAppStore } from '@/store/useAppStore';

/**
 * The floating layer over the canvas area (the properties panel is not part of it). Notices stack at
 * the top and the chat sits at the bottom of one column, so the two share the height instead of
 * overlapping. The side padding keeps both clear of the bpmn-js palette on the left;
 * the view cluster is part of the canvas and moves out of the dock's way on a narrow canvas (App.css).
 */
export function CanvasOverlay({ children }: { children: ReactNode }) {
  const panelCollapsed = useAppStore((state) => state.propertiesPanelCollapsed);
  return (
    <div
      className={`canvas-overlay pointer-events-none absolute inset-y-0 left-0 z-10 flex flex-col gap-2 pb-6 pr-[5.5rem] pt-3 transition-[right] duration-300 ease-in-out ${
        panelCollapsed ? 'right-0' : 'right-80'
      }`}
      data-testid="canvas-overlay"
    >
      <NoticeSlot />
      {children}
    </div>
  );
}
