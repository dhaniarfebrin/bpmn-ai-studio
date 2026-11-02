import { createContext, useContext } from 'react';

export type SlotKind = 'toast' | 'issue';
export type Slots = Record<SlotKind, HTMLElement | null>;

// Where each layer lives. undefined: no provider (unit tests), so a notice renders inline.
export const NoticeSlotContext = createContext<Slots | undefined>(undefined);

export interface NoticeControl {
  setSlot: (kind: SlotKind, slot: HTMLElement | null) => void;
  /** Registers one issue section; `label` is the short chip text when this is the only one, `count` how many items it lists (default 1). Returns the unregister. */
  registerIssue: (label?: string, count?: number) => () => void;
  /** All items of all sections, the number in "Issues (n)". */
  issueCount: number;
  /** The chip text: the only section's own label, else "Issues (n)". Empty when there are no issues. */
  issueLabel: string;
  /** The issues popover is open (it opens by itself when a new issue arrives). */
  issuesOpen: boolean;
  setIssuesOpen: (open: boolean) => void;
  /** Left edge of the issues chip in the viewport; the popover hangs from it. */
  chipLeft: number;
  setChipLeft: (left: number) => void;
}

export const NoticeControlContext = createContext<NoticeControl>({
  setSlot: () => {},
  registerIssue: () => () => {},
  issueCount: 0,
  issueLabel: '',
  issuesOpen: true,
  setIssuesOpen: () => {},
  chipLeft: 0,
  setChipLeft: () => {},
});

export const useNoticeControl = () => useContext(NoticeControlContext);
