import type { BpmnModdle } from 'bpmn-moddle';
import { isOwned, type Ext, type ExtObject } from '../extFormat';
import type { RichGraph } from '../richGraphSchema';
import type { ModdleElement } from './xml';

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
type DocAttrs = NonNullable<RichGraph['docAttrs']>;
type Definitions = NonNullable<RichGraph['definitions']>;
type Body = Omit<Ext, 'nested'>;

/**
 * What the importer does not map into RichGraph fields, per moddle element, in
 * the `ext` format (see extFormat.ts):
 * - `attrs`: `$attrs`, i.e. attributes in a namespace the moddle does not know
 *   (and `xmlns:*` declarations on the element), as written.
 * - `props`: descriptor properties not `isOwned`, as moddle-JSON. A property of
 *   the target's package on a BPMN type is keyed by its prefixed name
 *   (`camunda:asyncBefore`), a standard one by its local name. A reference to
 *   another moddle element is `{ "$ref": id }`. A typed element is
 *   `{ $type, ...props, $attrs? }`.
 * - `extensions`: `extensionElements.values` typed by the target's package.
 * - `raw`: XML of `extensionElements.values` the moddle cannot type (foreign
 *   namespace, or the other engine's namespace) and of typed ones holding such
 *   content. A concatenation of self-contained fragments (each declares its own
 *   namespaces), no XML declaration.
 * - `nested`: the same for children RichGraph owns, keyed `eventDefinitions[i]`,
 *   `loopCharacteristics`, `conditionExpression`, `timer`, and `<key>.<prop>`
 *   for an expression inside one of them (`eventDefinitions[0].condition`,
 *   `loopCharacteristics.loopCardinality`). The data and store declarations a
 *   reference points to are `dataObjectRef` / `dataStoreRef`.
 * `keep` names owned properties of `raw` itself that stay in `props` all the same (a
 * `documentation` that cannot become a `description`). Everything is `undefined` when empty.
 */
export interface Residuals {
  of(raw: ModdleElement, extra?: Record<string, ModdleElement | undefined>, keep?: readonly string[]): Ext | undefined;
  /** Root elements the exporter does not regenerate, as moddle-JSON; `report` gets what cannot be kept. */
  definitions(rootElements: ModdleElement[], report: (message: string) => void): Definitions | undefined;
  /** Namespaces (`{prefix: uri}`, '' for the default one) and attributes of `bpmn:definitions`. */
  docAttrs(root: ModdleElement): DocAttrs | undefined;
}

interface Property {
  name: string;
  isReference?: boolean;
  ns: { prefix: string; name: string };
}

interface Described {
  $descriptor?: { isGeneric?: boolean; properties?: Property[] };
  $attrs?: Record<string, string>;
}

const STANDARD_NAMESPACES = new Set([
  'http://www.omg.org/spec/BPMN/20100524/MODEL',
  'http://www.omg.org/spec/BPMN/20100524/DI',
  'http://www.omg.org/spec/DD/20100524/DC',
  'http://www.omg.org/spec/DD/20100524/DI',
  'http://www.w3.org/2001/XMLSchema-instance',
]);
const DEFAULT_TARGET_NAMESPACE = 'http://bpmn.io/schema/bpmn';

// The exporter regenerates these roots from the elements that use them, or RichGraph keeps them
// in its own lists (`messages`, `signals`, `errors`, `escalations`).
const REGENERATED_ROOTS = new Set([
  'bpmn:Process',
  'bpmn:Collaboration',
  'bpmn:Category',
  'bpmn:DataStore',
  'bpmn:Message',
  'bpmn:Signal',
  'bpmn:Error',
  'bpmn:Escalation',
]);

// Children RichGraph owns, and which of their properties hold an owned expression.
const OWNED_CHILDREN = ['eventDefinitions', 'loopCharacteristics', 'conditionExpression'];
const TIMER_EXPRESSIONS = ['timeDuration', 'timeDate', 'timeCycle'];

// Values the exporter writes by default, so that keeping them adds nothing.
const EXPORTER_DEFAULTS: Record<string, Record<string, unknown>> = {
  'bpmn:Process': { isExecutable: false },
};

type Drop = (element: ModdleElement) => void;

/** A typed element containing generic (unregistered) content; it can only be kept as XML. */
class GenericContent extends Error {}

const isEmpty = (value: object | undefined): boolean => !value || Object.keys(value).length === 0;

const isElement = (value: unknown): value is ModdleElement & Described =>
  typeof value === 'object' && value !== null && typeof (value as ModdleElement).$type === 'string';

const properties = (element: Described): Property[] => element.$descriptor?.properties ?? [];

// `xsi:type` is moddle's own bookkeeping: the reader keeps it in `$attrs` and the writer derives it from `$type`.
function attrsOf(element: Described): Record<string, string> | undefined {
  const attrs = Object.fromEntries(
    Object.entries(element.$attrs ?? {}).filter(([key]) => key !== 'xsi:type'),
  );
  return isEmpty(attrs) ? undefined : attrs;
}

function keyOf(type: string, property: Property): string {
  const typePrefix = type.split(':')[0];
  return property.ns.prefix === 'bpmn' || property.ns.prefix === typePrefix
    ? property.name
    : property.ns.name;
}

function toJson(value: unknown, reference: boolean, drop?: Drop): Json | undefined {
  if (value === null || value === undefined) return undefined;
  if (Array.isArray(value)) {
    const items = value
      .map((item) => toJson(item, reference, drop))
      .filter((item): item is Json => item !== undefined);
    return items;
  }
  if (isElement(value)) {
    if (reference) return value.id === undefined ? undefined : { $ref: value.id };
    if (drop && value.$descriptor?.isGeneric) {
      drop(value);
      return undefined;
    }
    return elementToJson(value, drop);
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  return undefined;
}

/** Moddle-JSON of an element and everything it contains; throws GenericContent on an unregistered type. */
function elementToJson(element: ModdleElement & Described, drop?: Drop): ExtObject {
  if (element.$descriptor?.isGeneric) throw new GenericContent(element.$type);
  const out: ExtObject = { $type: element.$type };
  for (const property of properties(element)) {
    const value = element[property.name];
    if (value === undefined || !Object.hasOwn(element, property.name)) continue;
    const json = toJson(value, property.isReference === true, drop);
    if (json !== undefined) out[keyOf(element.$type, property)] = json;
  }
  const attrs = attrsOf(element);
  if (attrs) out.$attrs = attrs;
  return out;
}


/**
 * Walks the moddle tree once to serialize everything that can only be kept as
 * XML (moddle's `toXML` is async, the importer's phases are not), then returns
 * the synchronous accessors the phases call.
 */
export async function createResiduals(
  moddle: BpmnModdle,
  root: ModdleElement,
): Promise<Residuals> {
  const toXml = (moddle as unknown as {
    toXML(element: object, options: { format: boolean; preamble: boolean }): Promise<{ xml: string }>;
  }).toXML.bind(moddle);
  const xmlOf = new WeakMap<object, string>();
  const needsXml = (element: ModdleElement & Described): boolean => {
    try {
      elementToJson(element);
      return false;
    } catch (error) {
      if (error instanceof GenericContent) return true;
      throw error;
    }
  };

  const pending: Promise<void>[] = [];
  const seen = new Set<object>();
  const store = (element: ModdleElement & Described) => {
    pending.push(
      toXml(element, { format: false, preamble: false }).then(({ xml }) => {
        xmlOf.set(element, xml);
      }),
    );
  };
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!isElement(value) || seen.has(value)) return;
    seen.add(value);
    if (value.$descriptor?.isGeneric) return;
    const values = (value.extensionElements as { values?: unknown[] } | undefined)?.values;
    for (const entry of values ?? []) {
      if (isElement(entry) && needsXml(entry)) store(entry);
    }
    for (const key of Object.keys(value)) {
      if (!key.startsWith('$') && key !== 'extensionElements') visit(value[key]);
    }
  };
  visit(root);
  await Promise.all(pending);

  const body = (element: ModdleElement & Described, keep: readonly string[] = []): Body | undefined => {
    const out: Body = {};

    const attrs = attrsOf(element);
    if (attrs) out.attrs = attrs;

    const props: Record<string, Json> = {};
    const defaults = EXPORTER_DEFAULTS[element.$type] ?? {};
    for (const property of properties(element)) {
      const name = property.name;
      if (name === 'extensionElements' || !Object.hasOwn(element, name)) continue;
      if (isOwned(element.$type, name) && !keep.includes(name)) continue;
      if (name in defaults && element[name] === defaults[name]) continue;
      const json = toJson(element[name], property.isReference === true);
      if (json === undefined || (Array.isArray(json) && json.length === 0)) continue;
      props[keyOf(element.$type, property)] = json;
    }
    if (!isEmpty(props)) out.props = props;

    const extensions: ExtObject[] = [];
    const raw: string[] = [];
    const values = (element.extensionElements as { values?: unknown[] } | undefined)?.values;
    for (const entry of values ?? []) {
      if (!isElement(entry)) continue;
      const xml = xmlOf.get(entry);
      if (xml !== undefined) raw.push(xml);
      else extensions.push(elementToJson(entry));
    }
    if (extensions.length > 0) out.extensions = extensions;
    if (raw.length > 0) out.raw = raw.join('');

    return isEmpty(out) ? undefined : out;
  };

  const nestedOf = (
    element: ModdleElement & Described,
    extra: Record<string, ModdleElement | undefined>,
  ): Record<string, Body> => {
    const nested: Record<string, Body> = {};
    const add = (key: string, child: unknown) => {
      if (!isElement(child)) return;
      const entry = body(child);
      if (entry) nested[key] = entry;
      // Expressions inside an owned child (condition, cardinality, timer value).
      for (const property of properties(child)) {
        if (property.isReference || !isOwned(child.$type, property.name)) continue;
        const expression = child[property.name];
        if (!isElement(expression) || Array.isArray(expression)) continue;
        const expressionKey = TIMER_EXPRESSIONS.includes(property.name)
          ? 'timer'
          : `${key}.${property.name}`;
        const expressionBody = body(expression);
        if (expressionBody) nested[expressionKey] = expressionBody;
      }
    };
    for (const property of OWNED_CHILDREN) {
      const value = element[property];
      if (Array.isArray(value)) value.forEach((child, index) => add(`${property}[${index}]`, child));
      else add(property, value);
    }
    for (const [key, child] of Object.entries(extra)) add(key, child);
    return nested;
  };

  const of: Residuals['of'] = (element, extra = {}, keep) => {
    const out: Ext = { ...body(element, keep) };
    const nested = nestedOf(element, extra);
    if (!isEmpty(nested)) out.nested = nested;
    return isEmpty(out) ? undefined : out;
  };

  const definitions: Residuals['definitions'] = (rootElements, report) => {
    const roots: ExtObject[] = [];
    for (const element of rootElements) {
      if (REGENERATED_ROOTS.has(element.$type)) continue;
      // The layout engine drops raw XML at document level, so a root stays moddle-JSON;
      // foreign content inside it has no JSON form and is reported.
      roots.push(
        elementToJson(element, (dropped) =>
          report(`${element.$type} ${element.id ?? '?'} skipped: foreign content <${dropped.$type}> is not preserved`),
        ),
      );
    }
    return roots.length > 0 ? { roots } : undefined;
  };

  const docAttrs: Residuals['docAttrs'] = (definitionsElement) => {
    const namespaces: Record<string, string> = {};
    const attrs: Record<string, string> = {};
    for (const [key, value] of Object.entries(definitionsElement.$attrs ?? {})) {
      if (key === 'xmlns' || key.startsWith('xmlns:')) {
        if (!STANDARD_NAMESPACES.has(value)) namespaces[key === 'xmlns' ? '' : key.slice('xmlns:'.length)] = value;
      } else attrs[key] = value;
    }
    for (const [key, value] of Object.entries(definitionsElement)) {
      if (key === 'id' || key.startsWith('$') || typeof value !== 'string') continue;
      if (key === 'targetNamespace' && value === DEFAULT_TARGET_NAMESPACE) continue;
      attrs[key] = value;
    }
    return isEmpty(namespaces) && isEmpty(attrs)
      ? undefined
      : {
          ...(isEmpty(namespaces) ? {} : { namespaces }),
          ...(isEmpty(attrs) ? {} : { attrs }),
        };
  };

  return { of, definitions, docAttrs };
}
