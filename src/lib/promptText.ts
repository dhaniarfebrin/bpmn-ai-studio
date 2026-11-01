// Untrusted text becomes one line, and none of it can open a section of a request.
// Case, spaces inside the brackets and fullwidth brackets do not get past it.
export const flat = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    .replace(/[[［]\s*(STATE|REQ|REQUEST|HISTORY|QUESTION|ERRORS|PRODUCT|SELECTION|SCREEN|FORMS|FORM|DMN|DECISIONS|DECISION\s+STEPS|PROBLEMS|VARIABLES|CONTEXT)\s*[\]］]/gi, (_match, tag: string) => `(${tag.toUpperCase()})`)
    .trim();
