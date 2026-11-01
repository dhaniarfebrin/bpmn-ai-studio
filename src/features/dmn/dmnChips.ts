import { t } from '@/i18n';
import type { DmnSelected } from './dmnStore';

/** What the user reads on a chip: the name of a decision, "Row 2 · Risk level", "Input Score · Risk level". */
export function dmnChipLabel(item: DmnSelected): string {
  const name = item.name.trim() || t('dmn.chip.unnamed');
  const decision = item.decisionName?.trim() || t('dmn.chip.unnamed');
  switch (item.kind) {
    case 'decision':
      return item.name.trim() || t('dmn.chip.decision');
    case 'inputData':
      return item.name.trim() || t('dmn.chip.inputData');
    case 'rule':
      return t('dmn.chip.row', { n: item.row ?? 0, decision });
    case 'input':
      return t('dmn.chip.input', { name, decision });
    default:
      return t('dmn.chip.output', { name, decision });
  }
}

/** Chips for the composer: `id` is the dmn-js item, so the chip's X can take it out of the selection. */
export const dmnChips = (items: readonly DmnSelected[]): { id: string; label: string }[] =>
  items.map((item) => ({ id: item.id, label: dmnChipLabel(item) }));
