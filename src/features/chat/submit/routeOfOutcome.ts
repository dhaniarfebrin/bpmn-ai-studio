import type { StickyRoute } from '@/lib/routing/stickyRoute';
import type { ModelOutcome } from './types';

/** The route a reply continues into the next turn: forms and decisions outcomes always, an answer or a question when marked. */
export function routeOfOutcome(outcome: ModelOutcome): StickyRoute | undefined {
  switch (outcome.kind) {
    case 'forms-change':
    case 'forms-generate':
    case 'forms-blocked':
      return 'form';
    case 'decisions':
      return 'dmn';
    case 'answer':
    case 'clarify':
      return outcome.route;
    default:
      return undefined;
  }
}
