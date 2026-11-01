import { checkBlackBoxes } from './semanticValidate/blackBox';
import { checkBoundaries } from './semanticValidate/boundaries';
import { checkCompensation } from './semanticValidate/compensation';
import { createContext, type SemanticRule } from './semanticValidate/context';
import { checkCoverage } from './semanticValidate/coverage';
import { checkEndpoints } from './semanticValidate/endpoints';
import { checkEventDefinitions } from './semanticValidate/eventDefinitions';
import { checkEventSubprocesses } from './semanticValidate/eventSubprocesses';
import { checkGateways } from './semanticValidate/gateways';
import { checkIds } from './semanticValidate/ids';
import { checkLinks } from './semanticValidate/links';
import { checkLoopMarkers } from './semanticValidate/loopMarkers';
import { checkRefs } from './semanticValidate/refs';

export type SemanticSeverity = 'error' | 'warning';

export interface SemanticIssue {
  code: string;
  severity: SemanticSeverity;
  message: string;
  elementId?: string;
  flowId?: string;
}

// Structural subset shared by RichGraph and the post-normalize graph. Kept
// independent of Zod so the validator can run on plain fixtures.
export interface SemanticGraph {
  process: { id: string; kind: 'process' | 'collaboration' };
  pools?: { id: string; name: string; blackBox?: boolean }[];
  lanes?: { id: string; poolId?: string }[];
  elements: {
    id: string;
    type: string;
    eventDefinition?: string;
    timer?: { type?: string; value?: string };
    loop?: { type?: string };
    attributes?: { condition?: string };
    attachedTo?: string;
    cancelActivity?: boolean;
    subprocessId?: string;
    triggeredByEvent?: boolean;
    isForCompensation?: boolean;
    transaction?: { method?: string; protocol?: string };
    linkName?: string;
    laneId?: string;
    ref?: string;
    instantiate?: boolean;
    isInterrupting?: boolean;
  }[];
  flows: { id: string; from: string; to: string; kind?: string; label?: string; ref?: string }[];
  // Root elements `ref` points to.
  messages?: { id: string }[];
  signals?: { id: string }[];
  errors?: { id: string }[];
  escalations?: { id: string }[];
}

// Order is user-visible: the first error picks the banner and the repair prompt.
const RULES: SemanticRule[] = [
  checkIds,
  checkEndpoints,
  checkBlackBoxes,
  checkCoverage,
  checkEventSubprocesses,
  checkEventDefinitions,
  checkCompensation,
  checkLoopMarkers,
  checkBoundaries,
  checkLinks,
  checkGateways,
  checkRefs,
];

export function validateGraphSemantics(graph: SemanticGraph): SemanticIssue[] {
  const ctx = createContext(graph);
  for (const rule of RULES) rule(ctx);
  return ctx.issues;
}
