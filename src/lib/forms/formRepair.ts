import { extractJson } from '../richGraphParse';

/**
 * Structural repair of a JSON reply with a local slip: a closer in the wrong place (a form closed
 * before its `fields` list), a missing closer at the end, a trailing comma, a missing comma between
 * two objects of a list, a property name left without its value. It only moves brackets and commas, never touches a string, and never
 * invents a value. The caller still validates the result, and accepts it only when it is complete.
 */
export function repairJson(raw: string): string {
  // `"op":"eq":false` for `"op":"eq","value":false`: the model folded the condition's value into the
  // operator. It is the one key/value slip DeepSeek repeats in a condition, so it is fixed by name.
  const text = raw.replace(/("op"\s*:\s*"[a-z]+")\s*:\s*/g, '$1,"value":');
  const out: string[] = [];
  const stack: string[] = [];
  let inString = false;
  // Last significant (non-space) character written outside a string.
  const last = () => {
    for (let i = out.length - 1; i >= 0; i--) {
      const c = out[i];
      if (c && !/\s/.test(c)) return { c, i };
    }
    return undefined;
  };
  const dropTrailingComma = () => {
    const l = last();
    if (l?.c === ',') out[l.i] = '';
  };
  const close = (opener: string) => (opener === '{' ? '}' : ']');

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      out.push(c);
      if (c === '\\') out.push(text[++i] ?? '');
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') {
      // A property name with no value (`{"sectionId","kind":"section"}`): the model dropped the
      // `:"..."`. Without it there is no key to read, so the name is left out; the normalizer
      // makes a key for a field that has none.
      const l = last();
      if (stack[stack.length - 1] === '{' && (l?.c === '{' || l?.c === ',')) {
        let j = i + 1;
        while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
        let k = j + 1;
        while (k < text.length && /\s/.test(text[k])) k++;
        if (j < text.length && (text[k] === ',' || text[k] === '}')) {
          i = text[k] === ',' ? k : j;
          continue;
        }
      }
      inString = true;
      out.push(c);
    } else if (c === '{' || c === '[') {
      // Two objects side by side in a list: the comma was forgotten.
      const l = last();
      if (c === '{' && stack[stack.length - 1] === '[' && (l?.c === '}' || l?.c === ']'))
        out.push(',');
      stack.push(c);
      out.push(c);
    } else if (c === '}' || c === ']') {
      const want = c === '}' ? '{' : '[';
      // A closer for something else: close what the model left open, then this one.
      while (stack.length && stack[stack.length - 1] !== want && stack.includes(want)) {
        dropTrailingComma();
        out.push(close(stack.pop()!));
      }
      if (stack[stack.length - 1] === want) {
        dropTrailingComma();
        stack.pop();
        out.push(c);
      }
      // else: a stray closer with nothing to close is dropped.
    } else out.push(c);
  }
  if (inString) return text;
  dropTrailingComma();
  while (stack.length) out.push(close(stack.pop()!));
  return out.join('');
}

export interface ParsedReply {
  value: unknown;
  /** The reply was not valid JSON as written and `repairJson` fixed it. */
  repaired: boolean;
}

/** The top-level `{...}` objects of a text, when it holds several one after the other. */
function topLevelObjects(text: string): string[] {
  const objects: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{' || c === '[') {
      if (depth === 0) start = i;
      depth++;
    } else if (c === '}' || c === ']') {
      depth = Math.max(0, depth - 1);
      if (depth === 0 && start >= 0) {
        objects.push(text.slice(start, i + 1));
        start = -1;
      }
    }
  }
  return objects;
}

/**
 * Two objects one after the other, `{"variables":[...]}` then `{"forms":[...]}`, for the one object
 * that was asked for. Merged key by key when each parses and no key repeats.
 */
function mergeObjects(text: string): Record<string, unknown> | undefined {
  const parts = topLevelObjects(text);
  if (parts.length < 2) return undefined;
  const merged: Record<string, unknown> = {};
  for (const part of parts) {
    let value: unknown;
    try {
      value = JSON.parse(part);
    } catch {
      return undefined;
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
    for (const [key, item] of Object.entries(value)) {
      if (key in merged) return undefined;
      merged[key] = item;
    }
  }
  return merged;
}

/** Parse a model reply: as written, else merged or repaired. `undefined` when none of them parses. */
export function parseReplyJson(text: string): ParsedReply | undefined {
  const body = extractJson(text);
  try {
    return { value: JSON.parse(body), repaired: false };
  } catch {
    const merged = mergeObjects(body);
    if (merged) return { value: merged, repaired: true };
    try {
      return { value: JSON.parse(repairJson(body)), repaired: true };
    } catch {
      return undefined;
    }
  }
}
