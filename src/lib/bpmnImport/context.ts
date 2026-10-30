import type { ModdleElement } from './xml';
import type { Residuals } from './residual';
import type { RootListKey } from '../rootElements';
import type {
  RichGraphElement,
  RichGraphFlow,
  RichGraphLane,
  RichGraphPool,
  RichGraphRoot,
} from '../richGraphSchema';

export type Scope = {
  process: ModdleElement;
  pool: RichGraphPool | undefined;
  poolId: string | undefined;
  firstLaneId: string | undefined;
};

export type RawFlow = {
  element: ModdleElement;
  kind: 'sequence' | 'message' | 'association';
};

/** Shared mutable state of one import run; each phase reads and appends to it in order. */
export interface ImportContext {
  issues: string[];
  warnings: string[];
  skipped: string[];
  // Names of the skipped elements by id, so a note can say "Review" instead of "Task_1".
  skippedNames: Map<string, string>;
  fail: (message: string) => void;
  // Ids of unsupported elements and of the flows touching them, so that a
  // skip never escalates into a "missing element" failure.
  skippedIds: Set<string>;
  skippedFlowIds: Set<string>;
  skip: (raw: ModdleElement, reason: string, ids: Set<string>) => void;
  pools: RichGraphPool[];
  scopes: Scope[];
  elements: RichGraphElement[];
  flows: RichGraphFlow[];
  lanes: RichGraphLane[];
  roots: Partial<Record<RootListKey, RichGraphRoot[]>>;
  rawFlows: RawFlow[];
  residual: Residuals;
  elementById: Map<string, RichGraphElement>;
  laneByNode: Map<string, string>;
  usedLaneIds: Set<string>;
  categoryRefs: Map<string, string[]>;
  groupByCategory: Map<string, string>;
  defaultFlows: Set<string>;
  dataObjectNames: Map<string, string>;
  dataStoreNames: Map<string, string>;
  addElement: (element: RichGraphElement) => void;
}

export function createImportContext(residual: Residuals): ImportContext {
  const issues: string[] = [];
  const skipped: string[] = [];
  const skippedNames = new Map<string, string>();
  const skippedIds = new Set<string>();
  const elements: RichGraphElement[] = [];
  const elementById = new Map<string, RichGraphElement>();
  const fail = (message: string) => {
    issues.push(message);
  };
  return {
    issues,
    warnings: [],
    skipped,
    skippedNames,
    fail,
    skippedIds,
    skippedFlowIds: new Set<string>(),
    skip: (raw, reason, ids) => {
      skipped.push(`${raw.$type} ${raw.id ?? '?'} skipped: ${reason}`);
      if (raw.id && typeof raw.name === 'string' && raw.name.trim()) skippedNames.set(raw.id, raw.name.trim());
      if (raw.id) ids.add(raw.id);
    },
    pools: [],
    scopes: [],
    elements,
    flows: [],
    lanes: [],
    roots: {},
    rawFlows: [],
    residual,
    elementById,
    laneByNode: new Map<string, string>(),
    usedLaneIds: new Set<string>(),
    categoryRefs: new Map<string, string[]>(),
    groupByCategory: new Map<string, string>(),
    defaultFlows: new Set<string>(),
    dataObjectNames: new Map<string, string>(),
    dataStoreNames: new Map<string, string>(),
    addElement: (element) => {
      if (elementById.has(element.id)) {
        fail(`duplicate element id ${element.id}`);
        return;
      }
      elementById.set(element.id, element);
      elements.push(element);
    },
  };
}
