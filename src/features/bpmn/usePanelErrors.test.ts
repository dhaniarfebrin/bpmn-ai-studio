import { describe, expect, it } from 'vitest';
import type { EngineIssue } from '@/lib/engineLint/engineLint';
import { errorsFor } from './usePanelErrors';

const issue = (elementId: string, entryIds: string[], severity: EngineIssue['severity'] = 'error', code = 'c7.calledElementRequired'): EngineIssue => ({
  elementId,
  entryIds,
  code,
  severity,
  rule: 'x',
  message: 'raw',
  params: { element: 'Run it' },
});

describe('errorsFor', () => {
  it('maps the entries of the errors of one step to their text', () => {
    const errors = errorsFor([issue('A', ['calledElement']), issue('B', ['other'])], 'A');
    expect(errors).toEqual({ calledElement: '"Run it" does not say which process it calls.' });
  });

  it('leaves out warnings, advice and checks without a field', () => {
    expect(errorsFor([issue('A', ['x'], 'warn'), issue('A', ['y'], 'info'), issue('A', [])], 'A')).toEqual({});
  });

  it('keeps the first text of an entry that two checks mark', () => {
    const errors = errorsFor([issue('A', ['x']), issue('A', ['x'], 'error', 'unknown.code')], 'A');
    expect(errors.x).toContain('does not say which process');
  });
});
