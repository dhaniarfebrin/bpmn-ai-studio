import { migrateDiagram } from '@bpmn-io/dmn-migrate';
import camundaDescriptor from 'camunda-dmn-moddle/resources/camunda.json' with { type: 'json' };
import { DmnModdle, type DmnModdleElement } from 'dmn-moddle';
import zeebeDescriptor from 'zeebe-dmn-moddle/resources/zeebe.json' with { type: 'json' };
import type { ExecutionTarget } from '../bpmnModdle';

/** A dmn-moddle object with the accessors moddle puts on every instance. */
export type DmnElement = DmnModdleElement & {
  $model: DmnModdle;
  $attrs: Record<string, string>;
  get(name: string): unknown;
  set(name: string, value: unknown): void;
};

const DESCRIPTORS = {
  c7: { camunda: camundaDescriptor },
  c8: { zeebe: zeebeDescriptor },
} as const;

/** Namespace a DMN file written by this app gets (the one Camunda Modeler uses). */
export const DMN_NAMESPACE = 'http://camunda.org/schema/1.0/dmn';

/**
 * A dmn-moddle that knows the target's extension package; `none` is plain DMN. Only the target's
 * own package is ever loaded, mirroring `createModdle` for BPMN.
 */
export function createDmnModdle(target: ExecutionTarget): DmnModdle {
  return target === 'none' ? new DmnModdle() : new DmnModdle({ ...DESCRIPTORS[target] });
}

export interface ParsedDmn {
  definitions: DmnElement;
  warnings: string[];
  /** The file was DMN 1.1 or 1.2 and was converted to 1.3 before parsing. */
  migrated: boolean;
}

const warningText = (warning: unknown) =>
  warning instanceof Error ? warning.message : typeof warning === 'string' ? warning : JSON.stringify(warning);

/**
 * Parses DMN XML with the target's moddle. dmn-js opens DMN 1.3 only, so 1.1 and 1.2 files are
 * migrated first (a 1.3 file passes through unchanged). Rejects when the XML cannot be parsed.
 */
export async function parseDmn(xml: string, target: ExecutionTarget): Promise<ParsedDmn> {
  const migratedXml = await migrateDiagram(xml);
  const { rootElement, warnings } = await createDmnModdle(target).fromXML(migratedXml, 'dmn:Definitions');
  return {
    definitions: rootElement as DmnElement,
    warnings: warnings.map(warningText),
    migrated: migratedXml !== xml,
  };
}

/** DMN XML of a parsed or built definitions tree. */
export async function serializeDmn(definitions: DmnElement): Promise<string> {
  const { xml } = await definitions.$model.toXML(definitions, { format: true });
  return xml;
}

/** A definitions element without decisions or diagram. Platform attributes come from `withDmnTarget`. */
export function emptyDefinitions(target: ExecutionTarget, name: string): DmnElement {
  const moddle = createDmnModdle(target);
  return moddle.create('dmn:Definitions', {
    id: `Definitions_${Math.random().toString(36).slice(2, 9)}`,
    name,
    namespace: DMN_NAMESPACE,
    drgElement: [],
  }) as DmnElement;
}
