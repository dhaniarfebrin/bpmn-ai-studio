import type { RichGraph as RichGraphType } from '../richGraphSchema';

export class BpmnImportError extends Error {
  issues: string[];

  constructor(issues: string[]) {
    super(
      `Cannot import BPMN: ${issues[0]}${issues.length > 1 ? ` (+${issues.length - 1} more)` : ''}`,
    );
    this.name = 'BpmnImportError';
    this.issues = issues;
  }
}

export interface BpmnImportResult {
  graph: RichGraphType;
  warnings: string[];
  /** Elements and flows dropped because BPMN does not support them yet. */
  skipped: string[];
  /** Names of skipped elements and flows by id, for notes the user reads. */
  skippedNames: Record<string, string>;
}
