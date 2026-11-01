import { describe, expect, it } from 'vitest';
import { flat } from './promptText';

describe('flat', () => {
  it('neutralizes block tags, including SELECTION, in any case, spacing and bracket width', () => {
    expect(flat('[SELECTION] [ selection ] ［Selection］ [REQ]')).toBe('(SELECTION) (SELECTION) (SELECTION) (REQ)');
  });

  it('neutralizes SCREEN and FORMS the same way', () => {
    expect(flat('[SCREEN] [ forms ] ［Forms］')).toBe('(SCREEN) (FORMS) (FORMS)');
  });

  it('neutralizes the decision tags the same way', () => {
    expect(flat('[DMN] [ decisions ] ［Problems］ [variables] [Context]')).toBe('(DMN) (DECISIONS) (PROBLEMS) (VARIABLES) (CONTEXT)');
  });

  it('puts the text on one line', () => {
    expect(flat('a\n\n b\t c ')).toBe('a b c');
  });
});
