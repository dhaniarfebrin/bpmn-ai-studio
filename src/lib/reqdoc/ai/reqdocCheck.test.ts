import { describe, expect, it } from 'vitest';
import {
  checkNarrative,
  guardNumbers,
  numbersIn,
  parseNarrativeReply,
  type CheckContext,
  type NarrativeReply,
} from './reqdocCheck';

const ctx = (over: Partial<CheckContext> = {}): CheckContext => ({
  requested: ['summary', 'goals', 'scope', 'metrics', 'assumptions'],
  refs: new Set(['process_leave', 't_form', 't_hr']),
  facts: 'More than 5 days? HR approval. Manager silent for 2 days. P2D',
  keep: [],
  ...over,
});

const reply = (sections: NarrativeReply['sections']): NarrativeReply => ({ sections });
const one = (
  id: string,
  text: string,
  extra: { refs?: string[]; confirm?: boolean } = {}
): NarrativeReply => reply([{ id, items: [{ text, ...extra }] }]);

describe('parseNarrativeReply', () => {
  it('reads raw JSON and JSON inside a fence', () => {
    const json = '{"sections":[{"id":"goals","items":[{"text":"a","refs":[],"confirm":true}]}]}';
    expect(parseNarrativeReply(json).ok).toBe(true);
    expect(parseNarrativeReply('```json\n' + json + '\n```').ok).toBe(true);
  });

  it('fails with a reason on text, on the wrong shape and on a wrong type', () => {
    expect(parseNarrativeReply('not json')).toEqual({
      ok: false,
      why: 'the reply was not valid JSON',
    });
    const shape = parseNarrativeReply('{"goals":[]}');
    expect(shape.ok).toBe(false);
    const type = parseNarrativeReply('{"sections":[{"id":"goals","items":[{"text":5}]}]}');
    expect(type.ok).toBe(false);
    if (!type.ok) expect(type.why).toContain('sections.0.items.0.text');
  });
});

describe('numbers', () => {
  it('finds numbers as written and without leading zeros', () => {
    expect([...numbersIn('5 days, 1,000 users, 07')].sort()).toEqual(
      ['07', '1,000', '5', '7'].sort()
    );
  });

  it('keeps numbers of the input and turns the others into [?]', () => {
    const known = numbersIn('More than 5 days');
    expect(guardNumbers('Leave over 5 days, 30 percent faster', known)).toEqual({
      text: 'Leave over 5 days, [?] percent faster',
      guarded: ['30'],
    });
  });

  it('guards compliance numbers and decimals', () => {
    const r = guardNumbers('Follow ISO 27001 and answer in 1.5 seconds', new Set());
    expect(r.text).toBe('Follow ISO [?] and answer in [?] seconds');
  });
});

describe('checkNarrative', () => {
  it('forces an unknown number to [?] and the item to confirm', () => {
    const { sections, diagnostics } = checkNarrative(
      one('summary', 'Requests above 10 days go to HR.', {
        refs: ['process_leave'],
        confirm: false,
      }),
      ctx()
    );
    expect(sections[0].items[0]).toMatchObject({
      text: 'Requests above [?] days go to HR.',
      status: 'confirm',
      origin: 'ai',
    });
    expect(diagnostics.map((d) => d.code)).toEqual([
      'reqdoc-number-guarded',
      'reqdoc-confirm-forced',
    ]);
  });

  it('keeps a number the input has and lets a restated fact stand as settled', () => {
    const { sections, diagnostics } = checkNarrative(
      one('summary', 'Leave of more than 5 days needs HR approval.', {
        refs: ['t_hr'],
        confirm: false,
      }),
      ctx()
    );
    expect(sections[0].items[0]).toMatchObject({ status: 'ok', refs: ['t_hr'] });
    expect(diagnostics).toEqual([]);
  });

  it('drops a ref that is not in the input and forces confirm when none is left', () => {
    const { sections, diagnostics } = checkNarrative(
      one('summary', 'HR approves long leave.', { refs: ['ghost', 'also_ghost'], confirm: false }),
      ctx()
    );
    expect(sections[0].items[0]).toMatchObject({ refs: [], status: 'confirm' });
    expect(diagnostics.map((d) => d.code)).toEqual(['reqdoc-ref-dropped', 'reqdoc-confirm-forced']);
    expect(diagnostics[0].detail).toBe('2');
  });

  it('keeps the valid refs next to a dropped one', () => {
    const { sections } = checkNarrative(
      one('summary', 'Employees file a form.', { refs: ['t_form', 'ghost'], confirm: false }),
      ctx()
    );
    expect(sections[0].items[0]).toMatchObject({ refs: ['t_form'], status: 'ok' });
  });

  it('marks every item of a proposal section to confirm, whatever the model says', () => {
    for (const id of ['goals', 'metrics', 'assumptions']) {
      const { sections, diagnostics } = checkNarrative(
        one(id, 'Employees get a recorded decision.', { refs: ['process_leave'], confirm: false }),
        ctx()
      );
      expect(sections[0].items[0].status).toBe('confirm');
      expect(diagnostics[0]).toMatchObject({
        code: 'reqdoc-confirm-forced',
        detail: 'proposal section',
      });
    }
  });

  it('treats a missing confirm flag as to confirm', () => {
    const { sections } = checkNarrative(one('summary', 'Text.', { refs: ['t_form'] }), ctx());
    expect(sections[0].items[0].status).toBe('confirm');
  });

  it('never sets an NFR target: numbers go and the item stays a question', () => {
    const { sections } = checkNarrative(
      one('nfr', 'The system shall answer in 2 s with 99.9% availability?', { confirm: false }),
      ctx({ requested: ['introduction', 'overall', 'nfr'], facts: 'nothing' })
    );
    expect(sections[0].items[0].text).toBe(
      'The system shall answer in [?] s with [?]% availability?'
    );
    expect(sections[0].items[0].status).toBe('confirm');
  });

  it('drops a section that was not asked for, and a derived section id', () => {
    const { sections, diagnostics } = checkNarrative(
      reply([
        { id: 'functional', items: [{ text: 'The system shall do anything.' }] },
        { id: 'questions', items: [{ text: 'Q' }] },
        { id: 'goals', items: [{ text: 'Faster decisions.' }] },
      ]),
      ctx()
    );
    expect(sections.map((s) => s.id)).toEqual(['goals']);
    expect(
      diagnostics.filter((d) => d.code === 'reqdoc-section-dropped').map((d) => d.detail)
    ).toEqual(['functional', 'questions']);
  });

  it('scrubs internal terms and payload tags, keeping a name the user wrote', () => {
    const { sections, diagnostics } = checkNarrative(
      reply([
        {
          id: 'goals',
          items: [
            { text: 'See [STATE] and the richGraph for ref=t_form details.' },
            { text: 'The [STEPS in flow order] list is clear.' },
            { text: 'Handle the editHistory of the originalPrompt.' },
          ],
        },
      ]),
      ctx()
    );
    const texts = sections[0].items.map((i) => i.text).join(' | ');
    expect(texts).not.toMatch(/\[STATE\]|richGraph|ref=|\[STEPS|editHistory|originalPrompt/);
    expect(texts).toContain('the diagram');
    expect(diagnostics.some((d) => d.code === 'reqdoc-text-scrubbed')).toBe(true);

    const kept = checkNarrative(
      one('goals', 'Fill the originalPrompt form.'),
      ctx({ keep: ['originalPrompt form'] })
    );
    expect(kept.sections[0].items[0].text).toBe('Fill the originalPrompt form.');
  });

  it('collapses whitespace, drops bullet marks and empty items, and removes duplicates', () => {
    const { sections } = checkNarrative(
      reply([
        {
          id: 'goals',
          items: [
            { text: '  - Faster\n decisions. ' },
            { text: 'faster decisions.' },
            { text: '   ' },
            { text: '## Fewer errors.' },
          ],
        },
      ]),
      ctx()
    );
    expect(sections[0].items.map((i) => i.text)).toEqual(['Faster decisions.', 'Fewer errors.']);
  });

  it('caps item text, refs and the number of items per section', () => {
    const long = `${'word '.repeat(200)}end`;
    const refs = Array.from({ length: 12 }, (_, i) => `r${i}`);
    const many = Array.from({ length: 10 }, (_, i) => ({
      text: `Goal number ${'a'.repeat(i + 1)}`,
    }));
    const { sections, diagnostics } = checkNarrative(
      reply([
        { id: 'summary', items: [{ text: long, refs, confirm: true }] },
        { id: 'goals', items: many },
      ]),
      ctx({ refs: new Set(refs) })
    );
    expect(sections[0].items[0].text.length).toBeLessThanOrEqual(400);
    expect(sections[0].items[0].text.endsWith('…')).toBe(true);
    expect(sections[0].items[0].refs).toHaveLength(8);
    expect(sections[1].items).toHaveLength(6);
    expect(diagnostics).toContainEqual({
      code: 'reqdoc-capped',
      section: 'goals',
      detail: '6 items',
    });
  });

  it('merges a section the model repeats and keeps the order of the request', () => {
    const { sections } = checkNarrative(
      reply([
        { id: 'goals', items: [{ text: 'One.' }] },
        { id: 'summary', items: [{ text: 'Two.' }] },
        { id: 'goals', items: [{ text: 'Three.' }, { text: 'One.' }] },
      ]),
      ctx()
    );
    expect(sections.map((s) => s.id)).toEqual(['summary', 'goals']);
    expect(sections[1].items.map((i) => i.text)).toEqual(['One.', 'Three.']);
  });

  it('leaves out a section with no usable item', () => {
    const { sections } = checkNarrative(one('goals', '   '), ctx());
    expect(sections).toEqual([]);
  });
});
