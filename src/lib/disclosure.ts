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
};

const TERMS: [RegExp, string | ((match: string, ...groups: string[]) => string)][] = [
  [/\b(?:RichGraph|richGraph|richgraph|Rich Graph)(?:\s+schema)?\b/g, 'diagram'],
  [/[[(](STATE|REQ|REQUEST|QUESTION|HISTORY|ERRORS|PRODUCT)[\])]/g, (_m, tag) => TAG_WORDS[tag]],
  [/\bneedsFullGraph\b/g, 'a larger change'],
  [/\beditHistory\b/g, 'edit history'],
  [/\boriginalPrompt\b/g, 'original request'],
  [/\blaneId\b/g, 'lane'],
  [/\bsubprocessId\b/g, 'subprocess'],
  [/\battachedTo\b/g, 'attached element'],
  [/\battributes\.custom\b/g, 'custom properties'],
  [/\bbpmnStudio\.placeholder\b/g, 'placeholder'],
  [/\bstripForEdit\b/g, 'the app'],
];

// Readable names for the types whose camel-case split would read oddly.
const TYPE_NAMES: Record<string, string> = {
  SubProcess: 'Subprocess',
  AdHocSubProcess: 'Ad-hoc Subprocess',
  DataObjectReference: 'Data Object',
  DataStoreReference: 'Data Store',
};

// `bpmn:BusinessRuleTask` becomes "Business Rule Task", with any backticks around it dropped.
const QNAME = /`?\bbpmn:([A-Za-z][A-Za-z]*)`?/g;

function readableType(local: string): string {
  const name = local[0].toUpperCase() + local.slice(1);
  return TYPE_NAMES[name] ?? name.replace(/([a-z])([A-Z])/g, '$1 $2');
}

/**
 * Replaces internal terms with user-facing wording. A term that is exactly a name in `keep` (an
 * element, lane or pool the user named so) stays as written. `hits` lists each distinct term found.
 */
export function scrubInternal(text: string, keep: Iterable<string> = []): Scrubbed {
  const kept = new Set([...keep].map((name) => name.trim().toLowerCase()));
  const hits = new Set<string>();
  let out = text;
  for (const [pattern, replacement] of TERMS) {
    out = out.replace(pattern, (match: string, ...groups: string[]) => {
      if (kept.has(match.toLowerCase())) return match;
      hits.add(match);
      return typeof replacement === 'string' ? replacement : replacement(match, ...groups);
    });
  }
  out = out.replace(QNAME, (match, local: string) => {
    if (kept.has(match.replace(/`/g, '').toLowerCase())) return match;
    hits.add(match.replace(/`/g, ''));
    return readableType(local);
  });
  return { text: out, hits: [...hits] };
}

/** `scrubInternal` for model text on its way to the user; each filtered answer leaves a diagnostic. */
export function scrubReply(text: string, keep: Iterable<string> = []): string {
  const { text: clean, hits } = scrubInternal(text, keep);
  if (hits.length > 0) recordDiagnostic('info', 'Internal term filtered', hits.slice(0, 8).join(', '));
  return clean;
}
