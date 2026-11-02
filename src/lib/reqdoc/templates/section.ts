import type { SectionId, SectionKind } from '../model';
import type { TextKey } from './text.en';

/** One entry of a template: which section, who writes it, and whether it starts switched on. */
export interface TemplateSection {
  id: SectionId;
  titleKey: TextKey;
  kind: SectionKind;
  enabled: boolean;
}

export function section(id: SectionId, kind: SectionKind, enabled = true): TemplateSection {
  return { id, titleKey: `section.${id}`, kind, enabled };
}
