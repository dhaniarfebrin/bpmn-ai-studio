import type { RenderGraph } from '../graphToXml';
import type { RichGraph, RichGraphElement } from '../richGraphSchema';
import type {
  ApplyModeler,
  BpmnFactoryLike,
  BpmnReplaceLike,
  CanvasLike,
  ElementFactoryLike,
  ElementRegistryLike,
  ModdleCopyLike,
  ModdleEl,
  ModelingLike,
} from './modeler';
import type { TargetDiagram } from './target';

// State shared by the validation pass and the mutation pass.
export type ApplyContext = {
  modeler: ApplyModeler;
  registry: ElementRegistryLike;
  prev: RichGraph;
  next: RichGraph;
  nodeById: Map<string, RenderGraph['nodes'][number]>;
  prevById: Map<string, RichGraphElement>;
  // Filled by the validation pass: ids of elements the op list creates.
  createdIds: Set<string>;
  // Filled by the validation pass: ids of elements the op list removes. bpmn-js drops the
  // connections attached to a removed shape, so later ops cannot use them or reconnect to it.
  removedIds: Set<string>;
  definitions: ModdleEl | null;
  targetDiagram: TargetDiagram;
};

// Services and bookkeeping the mutation pass adds once validation has passed.
export type MutationContext = ApplyContext & {
  modeling: ModelingLike;
  elementFactory: ElementFactoryLike;
  bpmnFactory: BpmnFactoryLike;
  moddleCopy: ModdleCopyLike;
  bpmnReplace: BpmnReplaceLike;
  canvas: CanvasLike;
  touchedIds: Set<string>;
};

// RichGraph element fields whose value lives in these moddle properties.
export const PATCH_MODDLE_PROPERTIES: Record<string, string> = {
  description: 'documentation',
  eventDefinition: 'eventDefinitions',
  timer: 'eventDefinitions',
  attributes: 'eventDefinitions',
  loop: 'loopCharacteristics',
  calledElement: 'calledElement',
  isForCompensation: 'isForCompensation',
  cancelActivity: 'cancelActivity',
};
