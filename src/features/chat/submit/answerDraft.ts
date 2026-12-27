// The text of an answer that is still being written, made safe to show. The model's raw text never reaches the screen:
// what is not yet safe to judge is held until more of it arrives.
import { scrubInternal } from '@/lib/disclosure';
import type { RichGraph } from '@/lib/richGraphSchema';
import { parseFindings } from './findings';
import { parseSuggestions } from './suggestions';

const MARKERS = ['FINDING:', 'SUGGEST:'];

// The part of the unfinished last line that can be shown.
function visibleTail(line: string): string {
  const rest = line.replace(/^[ \t]*(?:[-*][ \t]+)?/, '');
  if (rest.startsWith('|') || MARKERS.some((marker) => rest.startsWith(marker) || marker.startsWith(rest))) return '';
  // The last word may be half of a term; an unclosed "[" may be half of a block tag.
  const words = line.slice(0, Math.max(0, line.search(/\s\S*$/)));
  const open = words.lastIndexOf('[');
  const shown = open > words.lastIndexOf(']') ? words.slice(0, open) : words;
  // A lone list or heading mark would flash: a "-" under a paragraph even turns the paragraph into a heading.
  return /^[ \t]*(?:[-*+•]|#+|\d+[.)])$/.test(shown) ? '' : shown;
}

/** `text` is the whole reply so far; `keep` are the user's own words, as for the final reply. */
export function visibleDraft(text: string, graph: RichGraph | null, keep: Iterable<string>): string {
  const at = text.lastIndexOf('\n') + 1;
  const found = parseFindings(text.slice(0, at) + visibleTail(text.slice(at)), graph);
  return scrubInternal(parseSuggestions(found.text).text, keep).text;
}
