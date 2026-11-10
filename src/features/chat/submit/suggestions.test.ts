import { describe, expect, it } from 'vitest';
import { parseSuggestions } from './suggestions';

describe('parseSuggestions', () => {
  it('leaves a reply without SUGGEST lines as it is', () => {
    expect(parseSuggestions('The flow looks fine.\n\n- one\n- two')).toEqual({ text: 'The flow looks fine.\n\n- one\n- two', suggestions: [] });
  });

  it('strips one line and returns it', () => {
    expect(parseSuggestions('Add a rejection path.\nSUGGEST: Add a rejection path after Approve')).toEqual({
      text: 'Add a rejection path.',
      suggestions: ['Add a rejection path after Approve'],
    });
  });

  it('takes three and drops a fourth, which also leaves the text', () => {
    const reply = 'Ideas.\nSUGGEST: one\nSUGGEST: two\nSUGGEST: three\nSUGGEST: four';
    expect(parseSuggestions(reply)).toEqual({ text: 'Ideas.', suggestions: ['one', 'two', 'three'] });
  });

  it('drops an empty, an overlong and a repeated suggestion but still strips the lines', () => {
    const reply = `Text.\nSUGGEST:\nSUGGEST: ${'x'.repeat(81)}\nSUGGEST: same\nSUGGEST:   same  `;
    expect(parseSuggestions(reply)).toEqual({ text: 'Text.', suggestions: ['same'] });
  });

  it('does not treat SUGGEST in the middle of a sentence as a line', () => {
    expect(parseSuggestions('I SUGGEST: nothing here')).toEqual({ text: 'I SUGGEST: nothing here', suggestions: [] });
  });
});
