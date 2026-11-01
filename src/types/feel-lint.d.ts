// @bpmn-io/feel-lint ships no types. Declare only what the app imports.
declare module '@bpmn-io/feel-lint' {
  export interface FeelLintMessage {
    from: number;
    to: number;
    message?: string;
    severity: 'error' | 'warning' | 'info' | 'hint';
    type?: string;
  }

  export function lintExpression(
    expression: string,
    options?: {
      dialect?: 'expression' | 'unaryTests';
      parserDialect?: string;
      builtins?: { name: string }[];
      variables?: { name: string }[];
    },
  ): FeelLintMessage[];
}
