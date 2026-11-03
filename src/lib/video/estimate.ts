import { estimateCost, formatCost } from '../modelPricing';
import type { ProviderId } from '../providers';
import { narrationPayload } from './narration';
import type { Scenario, Tr } from './types';

/** A heuristic, tuned against the real token delta of a run: about 3.5 characters per token. */
const CHARS_PER_TOKEN = 3.5;
/** One sentence of about 25 words plus its JSON key. */
const OUTPUT_PER_SCENE = 45;
/** Room for the one retry a bad reply costs. */
const RETRY_MARGIN = 1.2;

export interface NarrationEstimate {
  calls: number;
  input: number;
  output: number;
}

const round10 = (n: number) => Math.round(n / 10) * 10;

/** Tokens for the narration of these scenarios: one call each, the system prompt and the scene facts in, a sentence per scene out. */
export function estimateNarration(
  scenarios: readonly Scenario[],
  systemPrompt: string,
  lang = 'English',
  laneName: (id?: string) => string = () => ''
): NarrationEstimate {
  if (scenarios.length === 0) return { calls: 0, input: 0, output: 0 };
  let chars = 0;
  let scenes = 0;
  for (const s of scenarios) {
    chars += systemPrompt.length + narrationPayload(s, lang, laneName).text.length;
    scenes += s.scenes.length;
  }
  return {
    calls: scenarios.length,
    input: round10((chars / CHARS_PER_TOKEN) * RETRY_MARGIN),
    output: round10(scenes * OUTPUT_PER_SCENE * RETRY_MARGIN),
  };
}

/** USD for the estimate, or null when the model has no verified price. */
export function estimateNarrationCost(
  estimate: NarrationEstimate,
  provider: ProviderId,
  model: string
): number | null {
  return estimateCost(provider, model, { input: estimate.input, output: estimate.output });
}

/** The cost block of the form, as one line. AI off costs nothing; an unpriced model shows tokens only. */
export function estimateCostLine(
  opts: { ai: boolean; estimate: NarrationEstimate; provider: ProviderId; model: string },
  tr: Tr
): string {
  if (!opts.ai) return tr('video.cost.off');
  const { estimate } = opts;
  const tokens = tr('video.cost.ai', {
    input: estimate.input.toLocaleString('en-US'),
    output: estimate.output.toLocaleString('en-US'),
    calls: estimate.calls,
  });
  const usd = estimateNarrationCost(estimate, opts.provider, opts.model);
  return usd === null ? `${tokens}. ${tr('video.cost.unpriced')}` : `${tokens}, ${formatCost(usd)}`;
}
