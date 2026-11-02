// bpmnlint and its camunda-compat plugin ship no types for the parts the engine check uses.
declare module 'bpmnlint' {
  export interface LintReport {
    id: string;
    message: string;
    category?: string;
    path?: (string | number)[];
    data?: Record<string, unknown>;
    propertiesPanel?: { entryIds?: string[] };
  }

  export class Linter {
    constructor(options: { resolver: unknown });
    lint(root: unknown, config?: { extends?: string | string[]; rules?: Record<string, unknown> }): Promise<Record<string, LintReport[]>>;
  }
}

declare module 'bpmnlint/lib/resolver/static-resolver' {
  export default class StaticResolver {
    constructor(cache: Record<string, unknown>);
  }
}

declare module 'bpmnlint-plugin-camunda-compat/rules/utils/error-types' {
  export const ERROR_TYPES: Readonly<Record<string, string>>;
}

// Rule modules, imported one by one by the generated rule cache.
declare module 'bpmnlint-plugin-camunda-compat/rules/*';
declare module 'bpmnlint/rules/*';
