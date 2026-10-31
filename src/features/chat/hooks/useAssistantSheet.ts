import { useEffect, useState } from 'react';
import { ONE_SHEET_BELOW, useAppStore } from '@/store/useAppStore';
import { useMediaQuery } from '@/lib/useMediaQuery';

/** Below this viewport width the sheet is an overlay drawer instead of a docked column. */
const NARROW_BELOW = 1024;

/**
 * Open state of the Assistant sheet.
 *  - Docked (>= 1024px): the persisted store flag decides, except that an empty first run keeps the
 *    sheet open, because the composer lives in it. Below 1280px it never shares the screen with the
 *    properties panel.
 *  - Drawer (< 1024px): a local flag; closed by default once the user has a diagram or a conversation.
 */
export function useAssistantSheet({ emptyStart, replies }: { emptyStart: boolean; replies: number }) {
  const narrow = useMediaQuery(`(max-width: ${NARROW_BELOW - 1}px)`);
  const oneSheet = useMediaQuery(`(max-width: ${ONE_SHEET_BELOW - 1}px)`);
  const collapsed = useAppStore((state) => state.assistantSheetCollapsed);
  const setCollapsed = useAppStore((state) => state.setAssistantSheetCollapsed);
  const propertiesCollapsed = useAppStore((state) => state.propertiesPanelCollapsed);
  const [drawerOpen, setDrawerOpen] = useState(emptyStart);

  // First run or an empty diagram with no conversation: the sheet stays open so there is always a way to ask.
  // Not while the properties panel holds the screen below 1280px, and not as a drawer.
  const forced = emptyStart && !narrow && !(oneSheet && !propertiesCollapsed);
  const open = narrow ? drawerOpen : !collapsed || forced;

  // One sheet at a time below 1280px: a persisted or resized state with both open drops the Assistant.
  useEffect(() => {
    if (!narrow && oneSheet && !propertiesCollapsed && !collapsed) setCollapsed(true);
  }, [narrow, oneSheet, propertiesCollapsed, collapsed, setCollapsed]);
  // The properties panel opened while the drawer is up: the drawer gives way.
  const [lastPropertiesCollapsed, setLastPropertiesCollapsed] = useState(propertiesCollapsed);
  if (lastPropertiesCollapsed !== propertiesCollapsed) {
    setLastPropertiesCollapsed(propertiesCollapsed);
    if (narrow && !propertiesCollapsed) setDrawerOpen(false);
  }

  const setOpen = (next: boolean) => {
    if (narrow) {
      setDrawerOpen(next);
      // Same one-sheet rule as docked: opening the drawer hides the properties panel.
      if (next) setCollapsed(false);
    } else {
      setCollapsed(!next);
    }
  };

  // A reply that arrived while the sheet was out of view.
  const [seen, setSeen] = useState(replies);
  if (open && seen !== replies) setSeen(replies);

  return { open, forced, narrow, setOpen, unread: !open && replies > seen };
}
