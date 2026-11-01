/**
 * The pre-check of the router: does this prompt look like it is about business rules (a decision table)? Pure
 * code, English and Indonesian words, no model call. A prompt without a signal never costs a router call.
 * It only decides whether to ask; the router decides what the request is.
 */

export interface DecisionSignals {
  /** The prompt names DMN itself: "DMN", "decision table", "tabel keputusan", "hit policy", "FEEL". */
  dmnTerm: boolean;
  /** Words for rules and policies that weigh only together with a band or a second rule word. */
  ruleWords: number;
  /** Comparisons and ranges: "< 600", "lebih dari 5 juta", "between 10 and 20", "15%". */
  bands: number;
  /** "if ... then" and "jika ... maka" clauses. Two are a plain gateway (the live eval: 5 of 7 such prompts were wasted router calls); three are a hit. */
  ifThen: number;
  /** The prompt is worth a router call. */
  hit: boolean;
}

const DMN_TERM =
  /\b(dmn|decision tables?|decision tabel|tabel keputusan|tabel aturan|rules? tables?|hit polic(?:y|ies)|business rule tasks?|decision logic)\b/i;
// The expression language, in capitals: the verb "feel" is not a signal.
const FEEL = /\bFEEL\b/;

const RULE_WORD =
  /\b(aturan|kebijakan|rules?|policy|policies|kriteria|criteria|scoring|skor|score|tiers?|tingkat|kategori|categories|threshold|ambang)\b/gi;

// Operators and words that bound a value. Currency and percent amounts count as a band too.
const BAND = new RegExp(
  [
    '(?:<=?|>=?|≤|≥)\\s*[\\p{Sc}\\d]',
    '\\b(?:lebih dari|kurang dari|lebih besar|lebih kecil|di atas|di bawah|diatas|dibawah|minimal|maksimal|paling sedikit|paling banyak)\\b',
    '\\b(?:more than|less than|greater than|at least|at most|over|under|above|below)\\s+[\\p{Sc}\\d]',
    '\\b(?:antara|between)\\b[^.;\\n]{1,40}?\\b(?:dan|and|sampai|hingga|to)\\b',
    '\\b\\d+(?:[.,]\\d+)?\\s*(?:%|persen|percent)',
    '\\b\\d[\\d.,]*\\s*(?:to|sampai|hingga|s/d|[-–])\\s*[\\p{Sc}]?\\d',
    '\\b(?:rp|idr|usd)\\.?\\s*\\d',
    '\\p{Sc}\\s*\\d',
  ].join('|'),
  'giu',
);

// A word that makes a value a condition: two bands next to it are a rule.
const CONDITIONAL = /\b(?:if|jika|kalau|apabila|bila|when|ketika)\b/i;

const IF_THEN = /\b(?:if|jika|kalau|apabila|bila)\b[^.;\n]*?(?:\b(?:then|maka)\b|=>|->|→)/gi;

const count = (text: string, pattern: RegExp): number => text.match(pattern)?.length ?? 0;

export function decisionSignals(prompt: string): DecisionSignals {
  const dmnTerm = DMN_TERM.test(prompt) || FEEL.test(prompt);
  const ruleWords = count(prompt, RULE_WORD);
  const bands = count(prompt, BAND);
  const ifThen = count(prompt, IF_THEN);
  const hit =
    dmnTerm ||
    bands >= 3 ||
    (bands >= 2 && CONDITIONAL.test(prompt)) ||
    ifThen >= 3 ||
    (ruleWords >= 1 && (bands >= 1 || ifThen >= 1)) ||
    ruleWords >= 3;
  return { dmnTerm, ruleWords, bands, ifThen, hit };
}
