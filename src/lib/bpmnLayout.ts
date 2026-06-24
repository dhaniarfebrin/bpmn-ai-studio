// @ts-expect-error - bpmn-auto-layout has no type declarations
import { layoutProcess } from 'bpmn-auto-layout';

export function xmlHasLaneOrPool(xml: string): boolean {
  return (
    /<bpmn:laneSet|<laneSet/i.test(xml) ||
    /<bpmn:lane\b|<lane\b/i.test(xml) ||
    /<bpmn:collaboration\b|<collaboration\b/i.test(xml) ||
    /<bpmn:participant\b|<participant\b/i.test(xml)
  );
}

export async function layoutBpmnXml(xml: string): Promise<string> {
  // If it's a simple process, delegate to bpmn-auto-layout
  return layoutProcess(xml);
}