import type { DocTemplate, SectionId } from '../model';
import { PRD_SECTIONS } from './prd';
import type { TemplateSection } from './section';
import { SRS_SECTIONS } from './srs';

export type { TemplateSection } from './section';
export { PRD_SECTIONS, SRS_SECTIONS };

export function templateSections(template: DocTemplate): readonly TemplateSection[] {
  return template === 'prd' ? PRD_SECTIONS : SRS_SECTIONS;
}

/** Sections the model may write into: everything that is not purely derived. */
export function aiSectionIds(template: DocTemplate): SectionId[] {
  return templateSections(template)
    .filter((t) => t.kind !== 'derived')
    .map((t) => t.id);
}
