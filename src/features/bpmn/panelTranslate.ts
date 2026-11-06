import { getCurrentLocale } from '@/i18n';
import { panelLabelsId } from '@/i18n/panelLabels.id';

/**
 * The `translate` service of the Properties panel. Same `{key}` replacement as diagram-js, but the
 * template is first looked up in the Indonesian dictionary when the screen is in Indonesian. A
 * template with no entry stays English. The locale is read on every call, so no modeler rebuild is
 * needed; the panel shows a change of language at its next render.
 */
export function translateLabel(template: string, replacements?: Record<string, string>): string {
  const text = getCurrentLocale() === 'id' ? (panelLabelsId[template] ?? template) : template;
  const values = replacements ?? {};
  return text.replace(/{([^}]+)}/g, (_, key: string) => values[key] || `{${key}}`);
}

export const PanelTranslateModule = {
  translate: ['value', translateLabel],
};
