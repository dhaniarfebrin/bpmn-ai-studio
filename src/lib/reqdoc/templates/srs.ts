import { section as s, type TemplateSection } from './section';

/** SRS (29148-style): numbered, testable, for the development team. */
export const SRS_SECTIONS: readonly TemplateSection[] = [
  s('info', 'derived'),
  s('introduction', 'mixed'),
  s('overall', 'mixed'),
  s('interfaces', 'derived'),
  s('functional', 'derived'),
  s('rules', 'derived'),
  s('data', 'derived'),
  s('events', 'derived'),
  s('nfr', 'mixed'),
  s('acceptance', 'derived'),
  s('traceability', 'derived'),
  s('engine', 'derived'),
  s('questions', 'derived'),
  s('diagram', 'derived'),
];
