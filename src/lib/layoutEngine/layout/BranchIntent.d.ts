// Types for BranchIntent.js (the vendored engine ships JavaScript without declarations).
import type { ModdleElement } from 'bpmn-moddle';

export declare function polarityOfText(text: string | undefined): -1 | 0 | 1;

export declare function branchScore(
  edge: ModdleElement,
  split: ModdleElement,
  outgoingOf: (node: ModdleElement) => ModdleElement[],
): number;

export declare function isDecision(node: ModdleElement): boolean;

export declare function classifyBranches(
  split: ModdleElement,
  edges: ModdleElement[],
  outgoingOf: (node: ModdleElement) => ModdleElement[],
): { classified: false } | { classified: true; main: ModdleElement; ordered: ModdleElement[] };
