import { useAppStore } from '@/store/useAppStore';
import { t } from '../i18n';
import type { ExecutionTarget } from './bpmnModdle';
import { withElementNames } from './friendlyMessages';
import { graphTarget } from './graphTarget';
import type { RichGraph } from './richGraphSchema';

/**
 * Engine data the app could not keep, as one list the user can see. Three places feed it:
 * `decorate` (data it could not write into the XML), `mergeOpaque` (data an edit had to drop) and
 * the importer's `skipped` entries about content it does not preserve. Only a diagram written for
 * an engine (`target` c7 or c8) reports: for plain BPMN the same entries stay in the diagnostics.
 */

export const LOSSY_ITEMS_SHOWN = 3;

const ENGINE_LABEL = {
  c7: 'lossy.engineC7',
  c8: 'lossy.engineC8',
  none: 'lossy.engineNone',
} as const;

/** One line for the banner and the export dialog: "Some Camunda 7 engine settings could not be kept: a; b; c and 2 more". */
export function lossySummary(items: readonly string[], target: ExecutionTarget | undefined): string {
  const shown = items.slice(0, LOSSY_ITEMS_SHOWN).join('; ');
  const list =
    items.length > LOSSY_ITEMS_SHOWN ? t('lossy.more', { items: shown, n: items.length - LOSSY_ITEMS_SHOWN }) : shown;
  return t('lossy.summary', { engine: t(ENGINE_LABEL[target ?? 'none']), items: list });
}

// Importer entries that say content was read but cannot be written back.
const NOT_PRESERVED = /\bis not preserved\b|\bare not preserved\b|attribute skipped|unknown content inside/;

/** Splits importer `skipped` entries: those about engine or foreign data, and the rest (unsupported BPMN). */
export function splitSkipped(skipped: readonly string[]): { engine: string[]; other: string[] } {
  const engine: string[] = [];
  const other: string[] = [];
  for (const entry of skipped) (NOT_PRESERVED.test(entry) ? engine : other).push(entry);
  return { engine, other };
}

/** Adds items to the list the user sees, with element names for ids. Nothing for a plain-BPMN diagram. */
export function reportEngineLossy(items: readonly string[], graph: RichGraph | null): void {
  if (items.length === 0 || !graph || graphTarget(graph) === 'none') return;
  useAppStore.getState().addEngineLossy(items.map((item) => withElementNames(item, graph)));
}

// What an edit dropped while merging engine data back. It is only reported once the edit is on
// the canvas: a declined or failed edit must not leave a warning about data that is still there.
let held: string[] = [];

export const holdEngineLossy = (items: readonly string[]): void => {
  held = [...held, ...items];
};

export const discardHeldEngineLossy = (): void => {
  held = [];
};

export function releaseHeldEngineLossy(graph: RichGraph | null): void {
  const items = held;
  held = [];
  reportEngineLossy(items, graph);
}
