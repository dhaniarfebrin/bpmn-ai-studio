import { RichGraph } from './richGraphSchema';

type Bag = Record<string, unknown>;
const isBag = (value: unknown): value is Bag =>
  !!value && typeof value === 'object' && !Array.isArray(value);

// Read from the schema, so a new enum value is repaired without touching this file.
const element = RichGraph.shape.elements.element.shape;
const ELEMENT_TYPES: readonly string[] = element.type.options;
const EVENT_DEFINITIONS: readonly string[] = element.eventDefinition.unwrap().options;
const TIMER_TYPES: readonly string[] = element.timer.unwrap().shape.type.options;
const FLOW_KINDS: readonly string[] = RichGraph.shape.flows.element.shape.kind.unwrap().options;

const plain = (text: string) => text.trim().toLowerCase().replace(/^bpmn:/, '');

/** Only canonical ISO 8601 forms: anything else is a guess, so it stays for the schema to reject. */
function timerTypeOf(value: string): string | undefined {
  const text = value.trim();
  if (/^R\d*\//.test(text)) return 'cycle';
  if (/^P(?:\d|T\d)/.test(text)) return 'duration';
  if (/^\d{4}-\d{2}-\d{2}/.test(text) && !Number.isNaN(Date.parse(text))) return 'date';
  return undefined;
}

const at = (path: string, key: string) => (path ? `${path}.${key}` : key);

// null never validates, so an optional field the model nulled is simply absent.
// attributes.custom is free-form: its nulls are data.
function dropNulls(node: unknown, path: string, repairs: string[]): void {
  if (Array.isArray(node)) {
    node.forEach((item, index) => dropNulls(item, `${path}[${index}]`, repairs));
    return;
  }
  if (!isBag(node)) return;
  for (const [key, value] of Object.entries(node)) {
    if (value === null) {
      delete node[key];
      repairs.push(`${at(path, key)}: null removed`);
    } else if (key !== 'custom') {
      dropNulls(value, at(path, key), repairs);
    }
  }
}

function fixEnum(bag: Bag, key: string, options: readonly string[], path: string, repairs: string[]): void {
  const value = bag[key];
  if (typeof value !== 'string' || options.includes(value)) return;
  const match = options.find((option) => plain(option) === plain(value));
  if (!match) return;
  bag[key] = match;
  repairs.push(`${at(path, key)}: "${value}" read as "${match}"`);
}

function fixTimer(owner: Bag, path: string, repairs: string[]): void {
  const timer = owner.timer;
  if (typeof timer === 'string') {
    const type = timerTypeOf(timer);
    if (!type) return;
    owner.timer = { type, value: timer.trim() };
    repairs.push(`${path}: text "${timer}" read as a ${type} timer`);
  } else if (isBag(timer)) {
    fixEnum(timer, 'type', TIMER_TYPES, path, repairs);
    if (typeof timer.type === 'string' && TIMER_TYPES.includes(timer.type)) return;
    const type = typeof timer.value === 'string' ? timerTypeOf(timer.value) : undefined;
    if (!type) return;
    timer.type = type;
    repairs.push(`${path}.type: set to ${type} from the value`);
  }
}

/**
 * Fixes cheap, unambiguous near-misses in parsed model output before schema validation:
 * null optional fields, a timer given as text, enum case. It never invents required data;
 * anything it cannot place is left for the schema to reject. Returns a copy.
 */
export function repairRichGraphJson(raw: unknown): { value: unknown; repairs: string[] } {
  if (!isBag(raw)) return { value: raw, repairs: [] };
  const value = structuredClone(raw);
  const repairs: string[] = [];
  dropNulls(value, '', repairs);
  const list = (key: string) => (Array.isArray(value[key]) ? (value[key] as unknown[]) : []);
  list('elements').forEach((item, index) => {
    if (!isBag(item)) return;
    const path = `elements[${index}]`;
    fixEnum(item, 'type', ELEMENT_TYPES, path, repairs);
    fixEnum(item, 'eventDefinition', EVENT_DEFINITIONS, path, repairs);
    fixTimer(item, `${path}.timer`, repairs);
  });
  list('flows').forEach((item, index) => {
    if (isBag(item)) fixEnum(item, 'kind', FLOW_KINDS, `flows[${index}]`, repairs);
  });
  return { value, repairs };
}
