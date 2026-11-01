import { isNCName } from '../extFormat';
import type { DmnElement } from './dmnModdle';

/**
 * Ids in a DMN tree. Code makes every id, never the model: a decision id is a camelCase NCName from its
 * key or name, every other element gets `<Type>_<random>`. The ids of decisions, rules, input columns
 * and output columns are what ops and a later chat selection point at, so they stay put once written.
 */

export interface IdSource {
  /** Replaces the random suffix generator, for tests. Receives the prefix, e.g. `Rule`. */
  newId?: (prefix: string) => string;
}

const KEYWORD_FALLBACK = { decision: 'decision', inputData: 'input' } as const;

const list = (element: DmnElement, key: string) => (element[key] as DmnElement[] | undefined) ?? [];

/** Every `id` in the tree below (and including) `root`. */
export function collectIds(root: DmnElement): Set<string> {
  const ids = new Set<string>();
  const seen = new Set<object>();
  const visit = (value: unknown) => {
    if (typeof value !== 'object' || value === null || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    const element = value as DmnElement;
    if (typeof element.$type !== 'string') return;
    if (typeof element.id === 'string' && element.id !== '') ids.add(element.id);
    for (const key of Object.keys(element)) if (!key.startsWith('$')) visit(element[key]);
  };
  visit(root);
  return ids;
}

/**
 * camelCase NCName from free text: accents dropped, words joined, first letter lower case. An empty
 * result becomes `fallback`; a leading digit gets a `d` in front.
 */
export function ncNameFromText(text: string, fallback: string): string {
  const words = text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  if (words.length === 0) return fallback;
  const joined = words
    .map((word, index) => (index === 0 ? word.charAt(0).toLowerCase() : word.charAt(0).toUpperCase()) + word.slice(1))
    .join('');
  const id = /^\p{N}/u.test(joined) ? `d${joined}` : joined;
  return isNCName(id) ? id : fallback;
}

/** `base`, or `base2`, `base3`, ... the first one `used` does not hold. Does not add it to `used`. */
export function uniqueId(used: ReadonlySet<string>, base: string): string {
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}${n}`)) return `${base}${n}`;
}

const randomSuffix = () => Math.random().toString(36).slice(2, 9);

/** `<prefix>_<random>`, not in `used`; the id is added to `used`. */
export function newElementId(used: Set<string>, prefix: string, source?: IdSource): string {
  for (;;) {
    const id = `${prefix}_${source?.newId ? source.newId(prefix) : randomSuffix()}`;
    if (!used.has(id)) {
      used.add(id);
      return id;
    }
  }
}

export type NamedKind = keyof typeof KEYWORD_FALLBACK;

/** The id a new decision or input data gets from its name, unique among `used`; `used` is not changed. */
export function deriveNamedId(used: ReadonlySet<string>, name: string, kind: NamedKind): string {
  return uniqueId(used, ncNameFromText(name, KEYWORD_FALLBACK[kind]));
}

export type IdTargetKind = 'decision' | 'inputData' | 'rule' | 'input' | 'output';

export interface IdTarget {
  kind: IdTargetKind;
  id: string;
  /** The decision a rule or a column belongs to; the decision itself for `decision`. */
  decisionId?: string;
}

/** What an id points at, so a selection (a decision, a rule row, an input or output column) can be told apart. */
export function locateId(definitions: DmnElement, id: string): IdTarget | undefined {
  for (const element of list(definitions, 'drgElement')) {
    if (element.id === id) {
      if (element.$type === 'dmn:Decision') return { kind: 'decision', id, decisionId: id };
      if (element.$type === 'dmn:InputData') return { kind: 'inputData', id };
      return undefined;
    }
    const logic = element.decisionLogic as DmnElement | undefined;
    if (element.$type !== 'dmn:Decision' || logic?.$type !== 'dmn:DecisionTable') continue;
    const decisionId = element.id as string;
    if (list(logic, 'rule').some((rule) => rule.id === id)) return { kind: 'rule', id, decisionId };
    if (list(logic, 'input').some((input) => input.id === id)) return { kind: 'input', id, decisionId };
    if (list(logic, 'output').some((output) => output.id === id)) return { kind: 'output', id, decisionId };
  }
  return undefined;
}
