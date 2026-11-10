// An answer that recommends diagram changes ends with up to three lines "SUGGEST: <one change>". Code strips them from
// the text and returns them as picks; a click sends one as a new request, which takes the normal edit path.
export const MAX_SUGGESTIONS = 3;
export const SUGGESTION_MAX_CHARS = 80;

const LINE = /^[ \t]*SUGGEST:(.*)$/;

export function parseSuggestions(reply: string): { text: string; suggestions: string[] } {
  const suggestions: string[] = [];
  const kept: string[] = [];
  for (const line of reply.split('\n')) {
    const match = LINE.exec(line);
    if (!match) {
      kept.push(line);
      continue;
    }
    // Every SUGGEST line leaves the text; a malformed, repeated or fourth one is dropped, not shown.
    const suggestion = match[1].replace(/\s+/g, ' ').trim();
    if (suggestion !== '' && suggestion.length <= SUGGESTION_MAX_CHARS && !suggestions.includes(suggestion) && suggestions.length < MAX_SUGGESTIONS) {
      suggestions.push(suggestion);
    }
  }
  return { text: kept.join('\n').trim(), suggestions };
}
