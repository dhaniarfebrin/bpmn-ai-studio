import { getCurrentLocale, t, type MessageKey } from '../i18n';
import { placeholderItems } from './enginePlaceholders';
import { oneLine } from './forms/formContext';
import { graphTarget } from './graphTarget';
import type { RichGraph } from './richGraphSchema';

/**
 * The [SCREEN] block of an answer call: what the user sees around the diagram that [STATE] does not
 * hold (the name in the top bar, the engine, the temporary values the app filled in, the warnings, the
 * names of the buttons). Built by code; every text of the diagram goes through `oneLine`.
 */

export interface ScreenInput {
  graph: RichGraph;
  /** The name in the top bar. */
  diagramName: string;
  /** The warnings the Issues popover shows, as the user reads them. */
  warnings?: readonly string[];
}

const MAX_PLACEHOLDERS = 10;
const MAX_WARNINGS = 5;
const WARNING_CHARS = 160;
const SECTION_CHARS = 450;

const ENGINE: Record<string, string> = {
  none: 'none (plain BPMN)',
  c7: 'Camunda 7',
  c8: 'Camunda 8',
};

const LANGUAGE: Record<string, string> = { en: 'English', id: 'Indonesian' };

// The names of the controls the assistant may point to, in the language the screen shows.
const UI_NAMES: MessageKey[] = [
  'forms.tab.properties',
  'forms.tab.form',
  'forms.task.open',
  'forms.generate.one',
  'forms.generate.regenerate',
  'forms.walk.start',
  'forms.settings.lock',
  'forms.task.undoAi',
  'dmn.topbar.decisions',
  'dmn.tab.decision',
  'dmn.ws.undoAi',
];

const clip = (text: string): string =>
  text.length > SECTION_CHARS ? `${text.slice(0, SECTION_CHARS - 1).trimEnd()}…` : text;

export function screenBlock({ graph, diagramName, warnings = [] }: ScreenInput): string {
  const lines = [
    '[SCREEN]',
    `Diagram name: "${oneLine(diagramName, 80)}". Engine: ${ENGINE[graphTarget(graph)] ?? 'none (plain BPMN)'}.`,
  ];

  const items = placeholderItems(graph);
  if (items.length > 0) {
    const shown = items.slice(0, MAX_PLACEHOLDERS).map((item) => {
      const kinds = item.kinds.map((kind) => t(`placeholder.kind.${kind}` as MessageKey)).join(', ');
      return `"${oneLine(item.name, 60)}" (${kinds})`;
    });
    const more = items.length - shown.length;
    lines.push(
      clip(
        `Temporary values the app filled so the diagram can deploy (not real settings): ${shown.join('; ')}${more > 0 ? `; +${more} more` : ''}`
      )
    );
  }

  const texts = warnings.map((w) => oneLine(w, WARNING_CHARS)).filter(Boolean);
  if (texts.length > 0) {
    const more = texts.length - MAX_WARNINGS;
    lines.push(
      clip(
        `Warnings shown to the user: ${texts.slice(0, MAX_WARNINGS).join(' | ')}${more > 0 ? ` | +${more} more` : ''}`
      )
    );
  }

  const locale = getCurrentLocale();
  lines.push(
    `UI language: ${LANGUAGE[locale] ?? locale}. On-screen names: ${UI_NAMES.map((key) => t(key)).join(', ')}`
  );
  return lines.join('\n');
}
