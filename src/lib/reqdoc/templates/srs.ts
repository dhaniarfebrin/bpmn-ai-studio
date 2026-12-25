import { section as s, type TemplateSection } from './section';

/**
 * SRS (29148-style): numbered, testable, for the development team. The process journey replaces the
 * catalogue of interfaces, functional requirements and events: the same requirements, one card per step.
 */
export const SRS_SECTIONS: readonly TemplateSection[] = [
  s('info', 'derived'),
  s('introduction', 'mixed'),
  s('overall', 'mixed'),
  s('journey', 'derived'),
  s('data', 'derived'),
  s('rules', 'derived'),
  s('nfr', 'mixed'),
  s('acceptance', 'derived'),
  s('traceability', 'derived'),
  s('engine', 'derived'),
  s('questions', 'derived'),
  s('diagram', 'derived'),
  s('raci', 'derived'),
];
