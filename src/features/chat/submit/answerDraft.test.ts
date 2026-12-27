import { describe, expect, it } from 'vitest';
import { visibleDraft } from './answerDraft';

const REPLY = [
  'Your [STATE] holds one bpmn:UserTask and a `bpmn:EndEvent` [DECISION STEPS] here.',
  '',
  '| Step | Result |',
  '|---|---|',
  '| Review | Fine |',
  '- FINDING: review | No clear name | rename this to Verify',
  'FINDING: review | Nobody is told | add a notice',
  'SUGGEST: Add a rejection path',
].join('\n');

const prefixes = Array.from({ length: REPLY.length + 1 }, (_, end) => visibleDraft(REPLY.slice(0, end), null, []));

describe('visibleDraft', () => {
  it('never shows a marker, tag or term, however far the reply has come', () => {
    for (const shown of prefixes) expect(shown).not.toMatch(/FIN|SUG|\[|STATE|DECISION|bpmn|review \|/);
  });

  it('shows the finished text with the tags and terms in words', () => {
    expect(prefixes.at(-1)).toBe(
      'Your the diagram holds one User Task and a End Event the decisions here.\n\n| Step | Result |\n|---|---|\n| Review | Fine |',
    );
  });

  it('holds the word and the table row that are still being written', () => {
    expect(visibleDraft('The manager appro', null, [])).toBe('The manager');
    expect(visibleDraft('Manager', null, [])).toBe('');
    expect(visibleDraft('Steps:\n| Review | Fi', null, [])).toBe('Steps:');
    expect(visibleDraft('Steps:\n- In', null, [])).toBe('Steps:');
  });
});
