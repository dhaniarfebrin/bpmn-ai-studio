import { BpmnModdle } from 'bpmn-moddle';
import { settleArtifacts } from './polishLayout/artifacts';
import { placeBranchLabels } from './polishLayout/branchLabels';
import { fitContainers } from './polishLayout/containers';
import { untangleGateways } from './polishLayout/gateways';
import { clashingLabels, placeEdgeLabels, placeShapeLabels } from './polishLayout/labels';
import { readPlanes, writeBack, type Moddle } from './polishLayout/model';
import { routeMessageFlows } from './polishLayout/messageFlows';
import { clearGrazingEdges } from './polishLayout/nudge';
import { separateFlows } from './polishLayout/separate';
import { validateLayoutXml } from './layoutValidate';

// Finishing touches for bpmn-auto-layout output, after the pools are back in order: labels of
// events, gateways and data objects get room that matches their text, a flow name on a line or
// shape moves beside its flow, and the branches of a gateway no longer share a line; data
// objects and annotations get out of the way of flows, and a flow that grazes a shape moves off
// it. A result with a label on a shape, edge or label that was clear before, or that
// validateLayoutXml likes less than the input, is dropped (first the re-routed branches, then
// those repairs, then everything), and input it cannot read comes back unchanged.

async function issueKeys(xml: string): Promise<Set<string>> {
  const { issues } = await validateLayoutXml(xml);
  return new Set(issues.map((issue) => `${issue.code}|${issue.subject ?? ''}|${issue.message}`));
}

async function attempt(xml: string, branches: boolean, repairs: boolean): Promise<string | null> {
  const moddle = new BpmnModdle() as Moddle;
  const { rootElement: defs } = await moddle.fromXML(xml);
  const planes = readPlanes(defs);
  const clashed = planes.map(clashingLabels);
  for (const plane of planes) {
    if (repairs) {
      settleArtifacts(plane);
      clearGrazingEdges(plane);
    }
    if (branches) untangleGateways(plane);
    if (branches) separateFlows(plane);
    if (repairs) routeMessageFlows(plane);
    placeEdgeLabels(plane);
    placeShapeLabels(plane);
    placeBranchLabels(plane);
  }
  if (planes.some((plane, i) => [...clashingLabels(plane)].some((id) => !clashed[i].has(id)))) return null;
  if (!writeBack(planes, moddle)) return null;
  const polished = (await moddle.toXML(defs, { format: true })).xml;
  const before = await issueKeys(xml);
  return [...(await issueKeys(polished))].every((key) => before.has(key)) ? polished : null;
}

export async function polishLayout(xml: string): Promise<string> {
  try {
    return fitContainers(
      (await attempt(xml, true, true)) ?? (await attempt(xml, false, true)) ?? (await attempt(xml, false, false)) ?? xml,
    );
  } catch {
    return xml;
  }
}
