import { section as s, type TemplateSection } from './section';

/** PRD (lean): what and why, for the client and the business owner. */
export const PRD_SECTIONS: readonly TemplateSection[] = [
  s('info', 'derived'),
  s('summary', 'mixed'),
  s('goals', 'ai'),
  s('users', 'derived'),
  s('scope', 'mixed'),
  s('stories', 'derived'),
  s('flow', 'derived'),
  s('rules', 'derived'),
  s('integrations', 'derived'),
  s('acceptance', 'derived'),
  s('metrics', 'ai'),
  s('questions', 'derived'),
  s('assumptions', 'ai'),
  s('raci', 'derived', false),
];
