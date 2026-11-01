// Untrusted text becomes one line, and none of it can open a section of a request.
export const flat = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    .replace(/\[(STATE|REQ|REQUEST|HISTORY|QUESTION|ERRORS|PRODUCT)\]/g, '($1)')
    .trim();
