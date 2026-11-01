import { describe, expect, it } from 'vitest';
import { flat } from './promptText';

describe('flat', () => {
  it('neutralizes block tags, including SELECTION, in any case, spacing and bracket width', () => {
    expect(flat('[SELECTION] [ selection ] ［Selection］ [REQ]')).toBe('(SELECTION) (SELECTION) (SELECTION) (REQ)');
  });

  it('puts the text on one line', () => {
    expect(flat('a\n\n b\t c ')).toBe('a b c');
  });
});
