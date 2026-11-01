import { recordDiagnostic } from './diagnostics';

/**
 * Last line of defence for text the model writes for the user: internal terms never reach the chat.
 * The list is narrow and unambiguous on purpose. "JSON" and "schema" are not on it: the workspace
 * backup is a JSON file, and the user may say so.
 */

export type Scrubbed = { text: string; hits: string[] };

// What the user reads instead of a block tag.
const TAG_WORDS: Record<string, string> = {
  STATE: 'the diagram',
  REQ: 'your request',
  REQUEST: 'your request',
  QUESTION: 'your question',
  HISTORY: 'the conversation',
  ERRORS: 'the checks',
  PRODUCT: 'the app information',
  SELECTION: 'your selection',
  SCREEN: 'the screen',
  FORMS: 'the forms',
};

// Tags of the decision (DMN) requests. Square brackets only, never "(DMN)" or "(decisions)": those read as ordinary prose.
const DMN_TAG_WORDS: Record<string, string> = {
  DMN: 'the decisions',
  DECISIONS: 'the decisions',
  'DECISION STEPS': 'the decisions',
  PROBLEMS: 'the checks',
  VARIABLES: 'the process variables',
  CONTEXT: 'the screen',
};

// Tag of the form-edit requests. Square brackets only, never "(form)": that reads as ordinary prose.
const FORM_TAG_WORDS: Record<string, string> = { FORM: 'the form' };

// `addRule` reads as "add rule". Op names are camel case, so no ordinary word matches.
const readableOp = (name: string) => name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

const TERMS: [RegExp, string | ((match: string, ...groups: string[]) => string)][] = [
  // Case, spaces, dashes, underscores, markdown marks and zero-width characters between the two words.
  [/\brich[\s_\-*`\u200b-\u200d\ufeff]*graph(?:\s+schema)?\b/gi, 'diagram'],
  [/[[(［]\s*(STATE|REQ|REQUEST|QUESTION|HISTORY|ERRORS|PRODUCT|SELECTION|SCREEN|FORMS)\s*[\])］]/gi, (_m, tag) => TAG_WORDS[tag.toUpperCase()]],
  [/[[［]\s*(DMN|DECISIONS|DECISION\s+STEPS|PROBLEMS|VARIABLES|CONTEXT)\s*[\]］]/gi, (_m, tag) => DMN_TAG_WORDS[tag.toUpperCase().replace(/\s+/g, ' ')]],
  [/[[［]\s*FORM\s*[\]］]/gi, (_m) => FORM_TAG_WORDS.FORM],
  [/\b(?:addField|updateField|changeKind|removeField|moveField|setCondition|updateForm)\b/g, (op) => readableOp(op)],
  [/\bshowIf\b/g, 'show only when'],
  [/\b(?:add|rename|remove|set|update|move)(?:Decision|HitPolicy|InputData|Input|Output|Rule|Literal|Requirement)\b/g, (op) => readableOp(op)],
  [/\bdecisionId\b/g, 'decision'],
  [/\brequiredId\b/g, 'required item'],
  [/\bhitPolicy\b/g, 'hit policy'],
  [/\bneedsFullGraph\b/gi, 'a larger change'],
  [/\beditHistory\b/gi, 'edit history'],
  [/\boriginalPrompt\b/gi, 'original request'],
  [/\blaneId\b/gi, 'lane'],
  [/\bsubprocessId\b/gi, 'subprocess'],
  [/\battachedTo\b/gi, 'attached element'],
  [/\battributes\.custom\b/gi, 'custom properties'],
  [/\bbpmnStudio\.placeholder\b/gi, 'placeholder'],
  [/\bstripForEdit\b/gi, 'the app'],
];

// Readable names for the types whose camel-case split would read oddly.
const TYPE_NAMES: Record<string, string> = {
  SubProcess: 'Subprocess',
  AdHocSubProcess: 'Ad-hoc Subprocess',
  DataObjectReference: 'Data Object',
  DataStoreReference: 'Data Store',
};

// `bpmn:BusinessRuleTask` becomes "Business Rule Task", with any backticks around it dropped. It is left as
// written inside XML: right after `<` or `</`, or as an attribute value.
const QNAME = /(?<!<\/?|=")`?\bbpmn:([A-Za-z][A-Za-z]*)`?/g;

function readableType(local: string): string {
  const name = local[0].toUpperCase() + local.slice(1);
  return TYPE_NAMES[name] ?? name.replace(/([a-z])([A-Z])/g, '$1 $2');
}

// Fenced blocks and backtick spans that hold XML are code: their QNames stay.
const CODE = /(```[\s\S]*?```|`[^`\n]*[<=][^`\n]*`)/g;

/**
 * Replaces internal terms with user-facing wording. A term that is part of a name in `keep` (an
 * element, lane, pool, flow label or note the user wrote) stays as written. `hits` lists each distinct
 * term found.
 */
export function scrubInternal(text: string, keep: Iterable<string> = []): Scrubbed {
  const names = [...keep].map((name) => name.toLowerCase()).filter(Boolean);
  const isKept = (term: string) => names.some((name) => name.includes(term.toLowerCase()));
  const hits = new Set<string>();
  let out = text;
  for (const [pattern, replacement] of TERMS) {
    out = out.replace(pattern, (match: string, ...groups: string[]) => {
      if (isKept(match)) return match;
      hits.add(match);
      return typeof replacement === 'string' ? replacement : replacement(match, ...groups);
    });
  }
  // Odd indexes of the split are the code segments.
  out = out
    .split(CODE)
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part.replace(QNAME, (match, local: string) => {
            const term = match.replace(/`/g, '');
            if (isKept(term)) return match;
            hits.add(term);
            return readableType(local);
          }),
    )
    .join('');
  return { text: out, hits: [...hits] };
}

/** `scrubInternal` for model text on its way to the user; each filtered answer leaves a diagnostic. */
export function scrubReply(text: string, keep: Iterable<string> = []): string {
  const { text: clean, hits } = scrubInternal(text, keep);
  if (hits.length > 0) recordDiagnostic('info', 'Internal term filtered', hits.slice(0, 8).join(', '));
  return clean;
}
