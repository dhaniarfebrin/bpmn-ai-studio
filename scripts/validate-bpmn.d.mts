import type { ExecutionTarget } from '../src/lib/bpmnModdle';

export interface LintReport {
  rule: string;
  category: string;
  id: string;
  message: string;
}

export interface BpmnValidation {
  target: ExecutionTarget;
  config: string;
  parseError?: string;
  moddleWarnings: string[];
  lint: LintReport[];
  xsd: { status: 'ok' | 'fail' | 'skipped'; output: string };
}

export function lintConfigFor(target: ExecutionTarget, xml: string): { extends: string[]; label: string };
export function validateBpmn(xml: string, options?: { xsd?: boolean }): Promise<BpmnValidation>;
export function lintCounts(result: BpmnValidation): Record<string, number>;
export function errorsOf(result: BpmnValidation): string[];
