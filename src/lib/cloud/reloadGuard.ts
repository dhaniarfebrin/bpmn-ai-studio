import { useAppStore } from '@/store/useAppStore';

function isEditable(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement | HTMLElement {
  return !!el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement).isContentEditable);
}

/** True when a page reload would lose something the user typed: unsent text in any textarea (the chat draft is only
 * component state), or a focused field whose value was changed. */
export function inputAtRisk(): boolean {
  for (const area of document.querySelectorAll('textarea')) if (area.value.trim() !== '') return true;
  const active = document.activeElement;
  if (!isEditable(active)) return false;
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return active.value !== active.defaultValue;
  return true;
}

/** Reloading is safe when the chat is idle and no input would be lost. */
export function canReloadPage(): boolean {
  return !useAppStore.getState().assistantBusy && !inputAtRisk();
}
