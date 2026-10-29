import { BpmnModdle } from 'bpmn-moddle';
import { untangleGateways } from './polishLayout/gateways';
import { clashingLabels, placeShapeLabels } from './polishLayout/labels';
import { readPlanes, writeBack, type Moddle } from './polishLayout/model';
import { validateLayoutXml } from './layoutValidate';

// Finishing touches for bpmn-auto-layout output, after the pools are back in order: labels of
// events, gateways and data objects get room that matches their text, and the branches of a
// gateway no longer share a line. A result with a label on a shape, edge or label that was clear
// before, or that validateLayoutXml likes less than the input, is dropped (first the re-routed
// branches, then everything), and input it cannot read comes back unchanged.

async function issueKeys(xml: string): Promise<Set<string>> {
  const { issues } = await validateLayoutXml(xml);
  return new Set(issues.map((issue) => `${issue.code}|${issue.subject ?? ''}|${issue.message}`));
}

async function attempt(xml: string, branches: boolean): Promise<string | null> {
  const moddle = new BpmnModdle() as Moddle;
  const { rootElement: defs } = await moddle.fromXML(xml);
  const planes = readPlanes(defs);
  const clashed = planes.map(clashingLabels);
  for (const plane of planes) {
    if (branches) untangleGateways(plane);
    placeShapeLabels(plane);
  }
  if (planes.some((plane, i) => [...clashingLabels(plane)].some((id) => !clashed[i].has(id)))) return null;
  if (!writeBack(planes, moddle)) return null;
  const polished = (await moddle.toXML(defs, { format: true })).xml;
  const before = await issueKeys(xml);
  return [...(await issueKeys(polished))].every((key) => before.has(key)) ? polished : null;
}

export async function polishLayout(xml: string): Promise<string> {
  try {
    return (await attempt(xml, true)) ?? (await attempt(xml, false)) ?? xml;
  } catch {
    return xml;
  }
}
