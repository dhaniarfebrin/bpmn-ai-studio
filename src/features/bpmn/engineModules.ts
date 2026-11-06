// @ts-expect-error - untyped bpmn-js package
import * as BpmnJsPropertiesPanel from 'bpmn-js-properties-panel';
import type { ModuleDeclaration } from 'didi';
import type { ExecutionTarget } from '@/lib/bpmnModdle';
import { behaviorsFor } from './engineBehaviors';
import { PanelTranslateModule } from './panelTranslate';
import { StudioPanelModule } from './StudioPanelModule';

/**
 * bpmn-js modules for the properties panel and the modeling behaviors of one target. Plain BPMN gets
 * the standard provider only; Camunda 7 and 8 add their own provider and behaviors (see
 * engineBehaviors), and the studio module that hides the internal placeholder row. Build a fresh set for each modeler.
 */
export function engineModules(target: ExecutionTarget): ModuleDeclaration[] {
  const base: ModuleDeclaration[] = [
    BpmnJsPropertiesPanel.BpmnPropertiesPanelModule,
    BpmnJsPropertiesPanel.BpmnPropertiesProviderModule,
    PanelTranslateModule,
  ];
  if (target === 'c7') {
    return [...base, BpmnJsPropertiesPanel.CamundaPlatformPropertiesProviderModule, StudioPanelModule, ...behaviorsFor(target)];
  }
  if (target === 'c8') {
    return [...base, BpmnJsPropertiesPanel.ZeebePropertiesProviderModule, StudioPanelModule, ...behaviorsFor(target)];
  }
  return base;
}
