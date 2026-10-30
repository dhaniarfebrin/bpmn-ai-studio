import type { ModdleElement } from 'bpmn-moddle';
import { createModdle } from './bpmnModdle';
import { resolveContainerIds } from './containerIds';
import { invalidKeyOf, isNCName, isQName, xmlFragmentError, type Ext } from './extFormat';
import { placeProcessExt } from './extMerge';
import type { RichGraph } from './richGraphSchema';
import { rootEntries } from './rootElements';

/**
 * Writes the data RichGraph keeps in `ext` (and the graph-level `definitions`,
 * `docAttrs`) back into the XML that `graphToXml` renders. The renderer only
 * knows the fields RichGraph owns; everything else (engine extensions, foreign
 * attributes, standard properties not modelled) is merged in here with the
 * target's moddle, so the result parses without warnings for that target.
 *
 * Fail-soft: data that cannot be written is reported in `lossy` and the rest of
 * the diagram is still rendered. A graph without any of these slots comes back
 * as the same string, untouched.
 *
 * Elements are found by id. A pool's participant and process are found by the ids the renderer
 * wrote for them (`resolveContainerIds`: `pool.id` and `pool.processId`, unless one had to be
 * written under another name). `$ref` values are resolved against every element of the
 * document; a ref to a pool or process id that was written under another name follows it.
 *
 * Meaning of the slots:
 * - `collaborationExt`: the collaboration, whatever the process holds.
 * - `process.ext`: the process, while the graph has no pool. A graph that has pools keeps it on
 *   the first process pool's `processExt`; `process.ext` found next to pools is moved there first.
 * - `pool.ext` / `pool.processExt`: the participant / its process.
 * - `ext` of a message, signal, error or escalation: that root element (written by the renderer).
 * - `ext.raw` and `definitions.raw`: XML fragments, accepted only when well-formed on their own
 *   (see `xmlFragmentError`), so they cannot leave their parent; `raw` goes into
 *   `extensionElements`, `definitions.raw` becomes root-level content.
 * - `ext.nested` keys: `eventDefinitions[0]`, `loopCharacteristics`,
 *   `conditionExpression`, `timer` (the first timer event definition), or any
 *   dotted path of such segments.
 */
export type DecorateResult = { xml: string; lossy: string[] };

type El = ModdleElement & {
  $attrs?: Record<string, string>;
  $children?: unknown[];
  get(name: string): unknown;
  set(name: string, value: unknown): void;
};
type PropertyDescriptor = { name: string; type: string; isMany?: boolean };
type Moddle = {
  create(type: string, attrs?: object): El;
  fromXML(xml: string, typeName?: string): Promise<{ rootElement: El }>;
  toXML(element: El, options: { format: boolean }): Promise<{ xml: string }>;
  getPropertyDescriptor(element: El, name: string): PropertyDescriptor | undefined;
  getPackages(): { prefix: string; uri: string }[];
};
type Json = unknown;

const BPMN_NS = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
// Declared by the renderer; a document namespace of the same prefix is never redeclared.
const RENDERED_PREFIXES = new Set(['bpmn', 'bpmndi', 'dc', 'di', 'xsi']);

const validPrefix = (prefix: string): boolean => isNCName(prefix) && prefix !== 'xml';

const escapeAttribute = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const hasKeys = (value: object | undefined): boolean => !!value && Object.keys(value).length > 0;

function extIsEmpty(ext: Ext | undefined): boolean {
  if (!ext) return true;
  const { nested, attrs, props, extensions, raw } = ext;
  const own = hasKeys(attrs) || hasKeys(props) || (extensions?.length ?? 0) > 0 || !!raw;
  return !own && !Object.values(nested ?? {}).some((body) => !extIsEmpty(body));
}

function hasSlots(graph: RichGraph): boolean {
  const { definitions, docAttrs, process, pools, lanes, elements, flows } = graph;
  return (
    !extIsEmpty(graph.collaborationExt) ||
    !!definitions?.roots?.length ||
    !!definitions?.raw?.length ||
    hasKeys(docAttrs?.namespaces) ||
    hasKeys(docAttrs?.attrs) ||
    ![process.ext, ...(pools ?? []).flatMap((p) => [p.ext, p.processExt])].every(extIsEmpty) ||
    ![...(lanes ?? []), ...elements, ...flows, ...rootEntries(graph).map(({ root }) => root)].every((item) =>
      extIsEmpty(item.ext),
    )
  );
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

// Attributes no property describes; moddle creates the record with the element.
const attributes = (element: El): Record<string, string> => (element.$attrs ??= {});

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// Every element of the document by id (first one wins), references included.
function indexIds(root: El): Map<string, El> {
  const index = new Map<string, El>();
  const seen = new Set<object>();
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const value = stack.pop();
    if (typeof value !== 'object' || value === null || seen.has(value)) continue;
    seen.add(value);
    if (Array.isArray(value)) {
      stack.push(...value);
      continue;
    }
    const element = value as El;
    if (typeof element.id === 'string' && !index.has(element.id)) index.set(element.id, element);
    for (const [key, child] of Object.entries(element)) {
      if (!key.startsWith('$')) stack.push(child);
    }
  }
  return index;
}

class Decorator {
  readonly lossy: string[] = [];
  private readonly pending: (() => void)[] = [];
  private readonly arrays: unknown[][] = [];
  private readonly packages: { prefix: string; uri: string }[];
  private namespaceDeclarations = '';

  private readonly moddle: Moddle;
  private readonly index: Map<string, El>;
  private readonly aliases: Map<string, El>;

  constructor(moddle: Moddle, index: Map<string, El>, aliases: Map<string, El>) {
    this.moddle = moddle;
    this.index = index;
    this.aliases = aliases;
    this.packages = moddle.getPackages();
  }

  /** Declarations of the document namespaces, so raw fragments may use their prefixes. */
  useNamespaces(namespaces: Record<string, string>): void {
    this.namespaceDeclarations = Object.entries(namespaces)
      .filter(([prefix]) => prefix !== '' && prefix !== 'bpmn' && validPrefix(prefix))
      .map(([prefix, uri]) => ` xmlns:${prefix}="${escapeAttribute(uri)}"`)
      .join('');
  }

  /** Declares the document's namespaces on definitions; the moddle declares its own packages and the renderer's. */
  declareNamespaces(defs: El, namespaces: Record<string, string>): void {
    for (const [prefix, uri] of Object.entries(namespaces)) {
      if (!prefix || prefix === 'xmlns' || RENDERED_PREFIXES.has(prefix)) continue;
      if (!validPrefix(prefix)) {
        this.lossy.push(`definitions: namespace prefix "${prefix}" not written (not an XML name)`);
        continue;
      }
      if (this.packages.some((pkg) => pkg.prefix === prefix && pkg.uri === uri)) continue;
      // moddle writes a declaration's value as it is, without escaping.
      attributes(defs)[`xmlns:${prefix}`] = escapeAttribute(uri);
    }
  }

  register(element: El): void {
    if (typeof element.id === 'string' && !this.index.has(element.id)) this.index.set(element.id, element);
  }

  find(id: string): El | undefined {
    return this.index.get(id);
  }

  /** Resolves every `$ref` met while building values; call once all of them are built. */
  resolveRefs(): void {
    for (const resolve of this.pending) {
      try {
        resolve();
      } catch (error) {
        this.lossy.push(`reference not written (${message(error)})`);
      }
    }
    this.pending.length = 0;
    for (const array of this.arrays) {
      const kept = array.filter((item) => item !== undefined);
      array.splice(0, array.length, ...kept);
    }
    this.arrays.length = 0;
  }

  setAttribute(owner: El, name: string, value: string): void {
    if (name === 'xmlns' || name.startsWith('xmlns:')) return;
    if (!isQName(name)) throw new Error('not an XML name');
    const descriptor = this.moddle.getPropertyDescriptor(owner, name);
    if (!descriptor || descriptor.isMany) {
      attributes(owner)[name] = value;
      return;
    }
    if (descriptor.type === 'Boolean') owner.set(name, value === 'true');
    else if (descriptor.type === 'Integer') owner.set(name, Number.parseInt(value, 10));
    else if (descriptor.type === 'Real') owner.set(name, Number.parseFloat(value));
    else owner.set(name, value);
  }

  // Keys of a moddle-JSON object end up as property and attribute names in the tag.
  private checkKeys(value: Record<string, unknown>): void {
    const badKey = invalidKeyOf(value);
    if (badKey !== undefined) throw new Error(`"${badKey}" is not an XML name`);
  }

  /** Builds moddle values from moddle-JSON; `$ref`s are resolved later by `resolveRefs`. */
  build(value: Json, assign: (built: unknown) => void, label: string): void {
    if (Array.isArray(value)) {
      const array: unknown[] = [];
      this.arrays.push(array);
      assign(array);
      value.forEach((item, i) => this.build(item, (built) => (array[i] = built), label));
      return;
    }
    if (!isPlainObject(value)) {
      assign(value);
      return;
    }
    if (typeof value.$ref === 'string') {
      const id = value.$ref;
      this.pending.push(() => {
        const target = this.index.get(id) ?? this.aliases.get(id);
        if (target) assign(target);
        else this.lossy.push(`${label}: reference to "${id}" not found`);
      });
      return;
    }
    if (typeof value.$type === 'string') {
      this.checkKeys(value);
      const element = this.moddle.create(value.$type);
      for (const [key, child] of Object.entries(value)) {
        if (key !== '$type') this.build(child, (built) => element.set(key, built), label);
      }
      this.register(element);
      assign(element);
      return;
    }
    this.checkKeys(value);
    const copy: Record<string, unknown> = {};
    assign(copy);
    for (const [key, child] of Object.entries(value)) this.build(child, (built) => (copy[key] = built), label);
  }

  /** Parses XML fragments that sit under `typeName` (an extension or a root) into moddle values. */
  async parseFragment(raw: string, typeName: string): Promise<El> {
    const refused = xmlFragmentError(raw);
    if (refused) throw new Error(refused);
    const tag = typeName === 'bpmn:Definitions' ? 'bpmn:definitions' : 'bpmn:extensionElements';
    const { rootElement } = await this.moddle.fromXML(
      `<${tag} xmlns:bpmn="${BPMN_NS}"${this.namespaceDeclarations}>${raw}</${tag}>`,
      typeName,
    );
    return rootElement;
  }

  async applyExt(owner: El, ext: Ext, label: string): Promise<void> {
    const step = async (what: string, run: () => void | Promise<void>) => {
      try {
        await run();
      } catch (error) {
        this.lossy.push(`${label}: ${what} not written (${message(error)})`);
      }
    };

    for (const [name, value] of Object.entries(ext.attrs ?? {})) {
      await step(`attribute ${name}`, () => this.setAttribute(owner, name, value));
    }
    for (const [name, value] of Object.entries(ext.props ?? {})) {
      await step(`property ${name}`, () => {
        if (!isQName(name)) throw new Error('not an XML name');
        this.build(value, (built) => owner.set(name, built), label);
      });
    }
    if ((ext.extensions?.length ?? 0) > 0 || ext.raw) {
      await step('extension elements', async () => {
        const container = this.extensionElements(owner);
        const values = container.get('values') as unknown[];
        for (const extension of ext.extensions ?? []) {
          this.build(extension, (built) => values.push(built), label);
        }
        if (ext.raw) {
          const parsed = await this.parseFragment(ext.raw, 'bpmn:ExtensionElements');
          values.push(...((parsed.get('values') as unknown[] | undefined) ?? []));
        }
      });
    }
    for (const [path, body] of Object.entries(ext.nested ?? {})) {
      if (extIsEmpty(body)) continue;
      const target = this.resolvePath(owner, path);
      if (!target) {
        this.lossy.push(`${label}: nested ${path} not found`);
        continue;
      }
      await this.applyExt(target, body, `${label} ${path}`);
    }
  }

  private extensionElements(owner: El): El {
    const existing = owner.get('extensionElements');
    if (isPlainObject(existing)) return existing as El;
    const created = this.moddle.create('bpmn:ExtensionElements');
    owner.set('extensionElements', created);
    return created;
  }

  private resolvePath(owner: El, path: string): El | undefined {
    let current: unknown = owner;
    for (const segment of path.split('.')) {
      const match = /^([\w:$-]+)(?:\[(\d+)\])?$/.exec(segment);
      if (!match || !isPlainObject(current)) return undefined;
      const [, name, position] = match;
      const element = current as El;
      if (name === 'timer' && position === undefined) {
        const definitions = (element.get('eventDefinitions') as El[] | undefined) ?? [];
        current = definitions.find((definition) => definition.$type === 'bpmn:TimerEventDefinition');
        continue;
      }
      const value = element.get(name);
      current = position === undefined ? value : Array.isArray(value) ? value[Number(position)] : undefined;
    }
    return isPlainObject(current) ? (current as El) : undefined;
  }
}

// Raw roots go after the semantic roots and before the diagram.
function spliceRoots(xml: string, roots: string[]): string {
  if (roots.length === 0) return xml;
  const block = roots.map((root) => `  ${root.trim()}\n`).join('');
  const diagram = /^[ \t]*<bpmndi:BPMNDiagram\b/m.exec(xml);
  const at = diagram?.index ?? xml.lastIndexOf('</bpmn:definitions>');
  return at < 0 ? xml : `${xml.slice(0, at)}${block}${xml.slice(at)}`;
}

/**
 * Merges the graph's `ext`, `definitions` and `docAttrs` into `xml`, the output of
 * `graphToXml` (before or after layout; DI is carried through untouched).
 */
export async function decorate(xml: string, graph: RichGraph): Promise<DecorateResult> {
  // Ids the renderer had to write under another name are reported whatever else the graph holds.
  const { notes } = resolveContainerIds(graph);
  if (!hasSlots(graph)) return { xml, lossy: notes };
  try {
    const decorated = await decorateXml(xml, graph);
    return { xml: decorated.xml, lossy: [...notes, ...decorated.lossy] };
  } catch (error) {
    return { xml, lossy: [...notes, `ext data not written: ${message(error)}`] };
  }
}

async function decorateXml(xml: string, source: RichGraph): Promise<DecorateResult> {
  const graph = placeProcessExt(source);
  const moddle = createModdle(graph.target ?? 'none') as unknown as Moddle;
  const { rootElement: defs } = await moddle.fromXML(xml);
  const rootElements = defs.get('rootElements') as El[];
  const collaboration = rootElements.find((root) => root.$type === 'bpmn:Collaboration');
  const participants = (collaboration?.get('participants') as El[] | undefined) ?? [];
  const processes = rootElements.filter((root) => root.$type === 'bpmn:Process');

  // The renderer keeps pool and process ids; one it had to rename is still reachable by the graph's id.
  const aliases = new Map<string, El>();
  const pools = graph.pools ?? [];
  const containerIds = resolveContainerIds(graph);
  const participantOf = (i: number): El | undefined =>
    participants.find((participant) => participant.id === containerIds.participants[i]);
  pools.forEach((pool, i) => {
    const participant = participantOf(i);
    if (!participant) return;
    aliases.set(pool.id, participant);
    const process = participant.get('processRef') as El | undefined;
    if (pool.processId && process) aliases.set(pool.processId, process);
  });
  if (graph.process.id && processes[0] && !pools.length) aliases.set(graph.process.id, processes[0]);

  const decorator = new Decorator(moddle, indexIds(defs), aliases);
  const { lossy } = decorator;
  const { docAttrs, definitions } = graph;

  if (docAttrs?.namespaces) {
    decorator.useNamespaces(docAttrs.namespaces);
    decorator.declareNamespaces(defs, docAttrs.namespaces);
  }
  for (const [name, value] of Object.entries(docAttrs?.attrs ?? {})) {
    try {
      decorator.setAttribute(defs, name, value);
    } catch (error) {
      lossy.push(`definitions: attribute ${name} not written (${message(error)})`);
    }
  }
  for (const [i, root] of (definitions?.roots ?? []).entries()) {
    try {
      decorator.build(root, (built) => rootElements.push(built as El), `definitions.roots[${i}]`);
    } catch (error) {
      lossy.push(`definitions.roots[${i}] not written (${message(error)})`);
    }
  }
  // moddle drops unknown elements under definitions, so raw roots are spliced in as text. Parsing
  // them first proves the fragment is well-formed and lets refs to their ids resolve.
  const rawRoots: string[] = [];
  for (const [i, raw] of (definitions?.raw ?? []).entries()) {
    try {
      const parsed = await decorator.parseFragment(raw, 'bpmn:Definitions');
      for (const root of (parsed.get('rootElements') as El[] | undefined) ?? []) decorator.register(root);
      rawRoots.push(raw);
    } catch (error) {
      lossy.push(`definitions.raw[${i}] not written (${message(error)})`);
    }
  }

  const apply = async (owner: El | undefined, ext: Ext | undefined, label: string, missing: string) => {
    if (extIsEmpty(ext)) return;
    if (!owner) {
      lossy.push(`${label}: ${missing}`);
      return;
    }
    await decorator.applyExt(owner, ext!, label);
  };

  await apply(collaboration, graph.collaborationExt, 'collaboration', 'not in the rendered XML');
  if (pools.length === 0) {
    await apply(processes[0], graph.process.ext, `process ${graph.process.id}`, 'not in the rendered XML');
  } else if (!extIsEmpty(graph.process.ext)) {
    lossy.push(`process ${graph.process.id}: ext not written, no pool holds the process`);
  }
  for (const [i, pool] of pools.entries()) {
    const participant = participantOf(i);
    const process = participant?.get('processRef') as El | undefined;
    await apply(participant, pool.ext, `pool ${pool.id}`, 'no participant in the rendered XML');
    // A single pool without lanes renders as a bare process.
    const owner = process ?? (pools.length === 1 && !collaboration ? processes[0] : undefined);
    await apply(owner, pool.processExt, `pool ${pool.id} process`, 'no process in the rendered XML');
  }
  const owned = [
    ...(graph.lanes ?? []).map((lane) => ({ id: lane.id, ext: lane.ext, kind: 'lane' })),
    ...graph.elements.map((element) => ({ id: element.id, ext: element.ext, kind: 'element' })),
    ...graph.flows.map((flow) => ({ id: flow.id, ext: flow.ext, kind: 'flow' })),
    ...rootEntries(graph).map(({ key, root }) => ({ id: root.id, ext: root.ext, kind: key.slice(0, -1) })),
  ];
  for (const { id, ext, kind } of owned) {
    await apply(decorator.find(id), ext, `${kind} ${id}`, 'not in the rendered XML');
  }

  decorator.resolveRefs();
  const { xml: decorated } = await moddle.toXML(defs, { format: true });
  return { xml: spliceRoots(decorated, rawRoots), lossy };
}
