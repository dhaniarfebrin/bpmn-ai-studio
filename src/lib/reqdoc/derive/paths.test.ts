import { describe, expect, it } from 'vitest';
import { getTemplate } from '@/features/chat/templates';
import { RichGraph } from '@/lib/richGraphSchema';
import { emptyRegistry } from '../ids';
import { derivePaths, MAX_PATHS, MAX_STEPS } from './paths';
import { PATHS_TEXT } from './paths.text';

type El = { id: string; type: string; name?: string } & Record<string, unknown>;
type Fl = { id?: string; from: string; to: string; label?: string; condition?: string; default?: boolean; kind?: string };

function graph(elements: El[], flows: Fl[]): RichGraph {
  return RichGraph.parse({
    version: 1,
    description: '',
    meta: { createdAt: 't', updatedAt: 't', originalPrompt: '' },
    process: { id: 'p', name: 'P', kind: 'process' },
    elements: elements.map((e) => ({ name: '', ...e })),
    flows: flows.map((f, i) => ({ ...f, id: f.id ?? `f${i}` })),
  });
}

const start = (name = 'Start'): El => ({ id: 's', type: 'bpmn:StartEvent', name });
const end = (id = 'e', name = 'Done'): El => ({ id, type: 'bpmn:EndEvent', name });
const task = (id: string, name: string): El => ({ id, type: 'bpmn:UserTask', name });
const gw = (id: string, name: string, type = 'bpmn:ExclusiveGateway'): El => ({ id, type, name });

const run = (g: RichGraph, lang: 'en' | 'id' = 'en', reg = emptyRegistry()) =>
  derivePaths(g, lang, reg);

describe('derivePaths', () => {
  it('writes one criterion for a straight path', () => {
    const r = run(graph([start(), task('a', 'Fill in form'), task('b', 'Check form'), end()], [
      { from: 's', to: 'a' },
      { from: 'a', to: 'b' },
      { from: 'b', to: 'e' },
    ]));
    expect(r.partial).toBe(false);
    expect(r.items).toHaveLength(1);
    expect(r.items[0].reqId).toBe('AC-01');
    expect(r.items[0].text.split('\n')).toEqual([
      'Given the process starts at "Start"',
      'When the process runs straight through, without a decision',
      'Then these steps are done in this order: "Fill in form" → "Check form"',
      'And the process ends at "Done"',
    ]);
    expect(r.items[0].refs).toEqual(['s', 'a', 'b', 'e']);
    expect(r.items[0].status).toBe('ok');
    expect(r.items[0].origin).toBe('derived');
    expect(r.criteria[0]).toMatchObject({ reqId: 'AC-01', given: 'the process starts at "Start"' });
  });

  const decision = graph(
    [start(), task('a', 'Review'), gw('g', 'Approved?'), task('b', 'Pay'), task('c', 'Reject'), end('e1', 'Paid'), end('e2', 'Rejected')],
    [
      { from: 's', to: 'a' },
      { from: 'a', to: 'g' },
      { from: 'g', to: 'b', label: 'Yes' },
      { from: 'g', to: 'c', label: 'No', default: true },
      { from: 'b', to: 'e1' },
      { from: 'c', to: 'e2' },
    ],
  );

  it('splits at an exclusive gateway, one criterion per branch, in flow order', () => {
    const r = run(decision);
    expect(r.items.map((i) => i.reqId)).toEqual(['AC-01', 'AC-02']);
    expect(r.items[0].text).toBe(
      [
        'Given the process starts at "Start"',
        'When the answer to "Approved?" is "Yes"',
        'Then these steps are done in this order: "Review" → "Pay"',
        'And the process ends at "Paid"',
      ].join('\n'),
    );
    expect(r.items[1].text).toContain('When the answer to "Approved?" is "No"');
    expect(r.items[1].text).toContain('And the process ends at "Rejected"');
    expect(r.items[0].refs).toContain('g');
  });

  it('writes Indonesian wording', () => {
    const r = run(decision, 'id');
    expect(r.items[0].text.split('\n')).toEqual([
      'Diketahui proses dimulai di "Start"',
      'Ketika jawaban untuk "Approved?" adalah "Yes"',
      'Maka langkah berikut dikerjakan dengan urutan ini: "Review" → "Pay"',
      'Dan proses berakhir di "Paid"',
    ]);
  });

  it('falls back to the condition, then to the target, when a branch has no label', () => {
    const g = graph(
      [start(), gw('g', 'Amount'), task('a', 'Fast'), task('b', 'Slow'), gw('g2', ''), end()],
      [
        { from: 's', to: 'g' },
        { from: 'g', to: 'a', condition: 'amount < 5' },
        { from: 'g', to: 'b', default: true },
        { from: 'a', to: 'e' },
        { from: 'b', to: 'e' },
      ],
    );
    const r = run(g);
    expect(r.items[0].text).toContain('When the answer to "Amount" is "amount < 5"');
    expect(r.items[1].text).toContain('When at "Amount" the process continues with "Slow"');
  });

  it('uses the first event of an event-based gateway', () => {
    const g = graph(
      [
        start(),
        gw('g', '', 'bpmn:EventBasedGateway'),
        { id: 'm', type: 'bpmn:IntermediateCatchEvent', name: 'Reply received' },
        { id: 't', type: 'bpmn:IntermediateCatchEvent', name: 'Wait 3 days' },
        end(),
      ],
      [
        { from: 's', to: 'g' },
        { from: 'g', to: 'm' },
        { from: 'g', to: 't' },
        { from: 'm', to: 'e' },
        { from: 't', to: 'e' },
      ],
    );
    const r = run(g);
    expect(r.items[0].text).toContain('When the event "Reply received" happens first');
    expect(r.items[1].text).toContain('"Wait 3 days"');
  });

  it('visits a loop once: a rework path, never a second rework', () => {
    const g = graph(
      [start(), task('a', 'Fix'), gw('g', 'Fixed?'), end()],
      [
        { from: 's', to: 'a' },
        { from: 'a', to: 'g' },
        { from: 'g', to: 'e', label: 'Yes' },
        { from: 'g', to: 'a', label: 'No' },
      ],
    );
    const r = run(g);
    expect(r.items).toHaveLength(2);
    expect(r.partial).toBe(false);
    expect(r.items[1].text).toContain('"Fix" → "Fix"');
    expect(r.items[1].text).toContain('When the answer to "Fixed?" is "No"\nAnd the answer to "Fixed?" is "Yes"');
  });

  it('runs every branch of a parallel split in one path and notes it', () => {
    const g = graph(
      [
        start(),
        gw('p1', '', 'bpmn:ParallelGateway'),
        task('a', 'Notify'),
        task('b', 'Book room'),
        gw('p2', '', 'bpmn:ParallelGateway'),
        task('c', 'Confirm'),
        end(),
      ],
      [
        { from: 's', to: 'p1' },
        { from: 'p1', to: 'a' },
        { from: 'p1', to: 'b' },
        { from: 'a', to: 'p2' },
        { from: 'b', to: 'p2' },
        { from: 'p2', to: 'c' },
        { from: 'c', to: 'e' },
      ],
    );
    const r = run(g);
    expect(r.items).toHaveLength(1);
    expect(r.items[0].text).toContain('"Notify" → "Book room" → "Confirm"');
    expect(r.items[0].text).toContain('And some of these steps can run at the same time');
    expect(r.items[0].text).toContain('When the process runs straight through');
  });

  it('does not stall on a parallel join fed by an exclusive split', () => {
    const g = graph(
      [start(), gw('x', 'Pick', 'bpmn:ExclusiveGateway'), task('a', 'A'), task('b', 'B'), gw('j', '', 'bpmn:ParallelGateway'), end()],
      [
        { from: 's', to: 'x' },
        { from: 'x', to: 'a', label: 'a' },
        { from: 'x', to: 'b', label: 'b' },
        { from: 'a', to: 'j' },
        { from: 'b', to: 'j' },
        { from: 'j', to: 'e' },
      ],
    );
    const r = run(g);
    expect(r.items).toHaveLength(2);
    for (const i of r.items) expect(i.text).toContain('the process ends at "Done"');
  });

  it('marks a path that dead-ends without an end event as to confirm', () => {
    const r = run(graph([start(), task('a', 'Do it')], [{ from: 's', to: 'a' }]));
    expect(r.items[0].status).toBe('confirm');
    expect(r.items[0].text).toContain('Then these steps are done in this order: "Do it"');
    expect(r.items[0].text).toContain('And the path stops after "Do it" and no end event follows');
  });

  it('names unnamed tasks, skips unnamed events, and keeps names on one line', () => {
    const g = graph(
      [
        start(''),
        task('a', ''),
        { id: 'i', type: 'bpmn:IntermediateThrowEvent', name: '' },
        task('b', 'Line one\n"quoted" [PRODUCT]'),
        end('e', ''),
      ],
      [
        { from: 's', to: 'a' },
        { from: 'a', to: 'i' },
        { from: 'i', to: 'b' },
        { from: 'b', to: 'e' },
      ],
    );
    const lines = run(g).items[0].text.split('\n');
    expect(lines[0]).toBe('Given the process starts');
    expect(lines[2]).toBe(`Then these steps are done in this order: "unnamed step" → "Line one 'quoted' (PRODUCT)"`);
    expect(lines[3]).toBe('And the process ends');
  });

  it('treats a subprocess as one step and ignores its children, boundary events and message flows', () => {
    const g = graph(
      [
        start(),
        { id: 'sp', type: 'bpmn:SubProcess', name: 'Check' },
        { id: 'in', type: 'bpmn:Task', name: 'Inside', subprocessId: 'sp' },
        { id: 'bd', type: 'bpmn:BoundaryEvent', name: 'Late', attachedTo: 'sp' },
        task('esc', 'Escalate'),
        end(),
      ],
      [
        { from: 's', to: 'sp' },
        { from: 'sp', to: 'e' },
        { from: 'bd', to: 'esc' },
        { from: 'esc', to: 'e' },
        { from: 'in', to: 'e', kind: 'message' },
      ],
    );
    const r = run(g);
    expect(r.items).toHaveLength(1);
    expect(r.items[0].text).toContain('"Check"');
    expect(r.items[0].text).not.toContain('Inside');
    expect(r.items[0].text).not.toContain('Escalate');
  });

  it('starts from a step without incoming flow when there is no start event, and says so for an empty graph', () => {
    const r = run(graph([task('a', 'First'), end()], [{ from: 'a', to: 'e' }]));
    expect(r.items[0].text).toContain('Given the process starts at "First"');
    const empty = run(graph([], []));
    expect(empty.items).toEqual([
      { text: PATHS_TEXT.en['note.none'], refs: [], status: 'confirm', origin: 'derived' },
    ]);
    expect(empty.criteria).toEqual([]);
    expect(empty.partial).toBe(false);
  });

  it('lists every path of each start event', () => {
    const g = graph(
      [start('A'), { id: 's2', type: 'bpmn:StartEvent', name: 'B' }, end()],
      [
        { from: 's', to: 'e' },
        { from: 's2', to: 'e' },
      ],
    );
    const r = run(g);
    expect(r.items.map((i) => i.text.split('\n')[0])).toEqual([
      'Given the process starts at "A"',
      'Given the process starts at "B"',
    ]);
  });

  describe('caps', () => {
    /** n binary decisions in a row, each branch a task, merging before the next: 2^n paths. */
    const chain = (n: number) => {
      const els: El[] = [start()];
      const fl: Fl[] = [];
      let prev = 's';
      for (let i = 0; i < n; i++) {
        els.push(gw(`g${i}`, `G${i}`), task(`a${i}`, `A${i}`), task(`b${i}`, `B${i}`));
        fl.push(
          { from: prev, to: `g${i}` },
          { from: `g${i}`, to: `a${i}`, label: 'a' },
          { from: `g${i}`, to: `b${i}`, label: 'b' },
        );
        els.push(gw(`m${i}`, '', 'bpmn:InclusiveGateway'));
        fl.push({ from: `a${i}`, to: `m${i}` }, { from: `b${i}`, to: `m${i}` });
        prev = `m${i}`;
      }
      els.push(end());
      fl.push({ from: prev, to: 'e' });
      return graph(els, fl);
    };

    it('lists 30 paths and counts the rest', () => {
      const r = run(chain(6));
      expect(MAX_PATHS).toBe(30);
      expect(r.criteria).toHaveLength(30);
      expect(r.partial).toBe(true);
      expect(r.items.at(-1)).toMatchObject({ text: '34 more paths are not listed.', status: 'ok' });
      expect(r.items.at(-1)!.reqId).toBeUndefined();
    });

    it('stops counting when the path count explodes', () => {
      const r = run(chain(20));
      expect(r.criteria).toHaveLength(30);
      expect(r.partial).toBe(true);
      expect(r.items.at(-1)!.text).toBe(
        'The process has more paths than the limit of 30; the list is partial.',
      );
    });

    it('leaves out a path with more than 200 steps', () => {
      const els: El[] = [start()];
      const fl: Fl[] = [];
      let prev = 's';
      for (let i = 0; i < MAX_STEPS + 5; i++) {
        els.push(task(`t${i}`, `T${i}`));
        fl.push({ from: prev, to: `t${i}` });
        prev = `t${i}`;
      }
      els.push(end());
      fl.push({ from: prev, to: 'e' });
      const r = run(graph(els, fl));
      expect(r.criteria).toEqual([]);
      expect(r.partial).toBe(true);
      expect(r.items).toEqual([
        { text: '1 paths with more than 200 steps are not listed.', refs: [], status: 'ok', origin: 'derived' },
      ]);
    });

    it('keeps a path that has exactly 200 steps', () => {
      const els: El[] = [start()];
      const fl: Fl[] = [];
      let prev = 's';
      for (let i = 0; i < MAX_STEPS - 2; i++) {
        els.push(task(`t${i}`, `T${i}`));
        fl.push({ from: prev, to: `t${i}` });
        prev = `t${i}`;
      }
      els.push(end());
      fl.push({ from: prev, to: 'e' });
      const r = run(graph(els, fl));
      expect(r.criteria).toHaveLength(1);
      expect(r.partial).toBe(false);
    });
  });

  describe('ids', () => {
    const review = (extra: boolean, branches: { to: string; label: string; id: string }[]) => {
      const els: El[] = [start(), task('a', 'Review'), gw('g', 'Approved?')];
      const fl: Fl[] = [{ from: 's', to: 'a' }];
      if (extra) {
        els.push(task('new', 'Extra step'));
        fl.push({ from: 'a', to: 'new' }, { from: 'new', to: 'g' });
      } else fl.push({ from: 'a', to: 'g' });
      for (const b of branches) {
        els.push(task(`t-${b.to}`, b.to), end(`e-${b.to}`, `End ${b.to}`));
        fl.push({ id: b.id, from: 'g', to: `t-${b.to}`, label: b.label }, { from: `t-${b.to}`, to: `e-${b.to}` });
      }
      return graph(els, fl);
    };
    const yes = { to: 'Pay', label: 'Yes', id: 'fy' };
    const no = { to: 'Reject', label: 'No', id: 'fn' };
    const maybe = { to: 'Escalate', label: 'Maybe', id: 'fm' };

    it('keeps a number when a step is added and never reuses a retired one', () => {
      const first = run(review(false, [yes, no]));
      expect(first.items.map((i) => i.reqId)).toEqual(['AC-01', 'AC-02']);

      const second = run(review(true, [yes, no]), 'en', first.registry);
      expect(second.items.map((i) => i.reqId)).toEqual(['AC-01', 'AC-02']);
      expect(second.items[0].text).toContain('"Review" → "Extra step" → "Pay"');

      // A third branch gets the next number; dropping it again keeps the others.
      const third = run(review(true, [yes, no, maybe]), 'en', second.registry);
      expect(third.items.map((i) => i.reqId)).toEqual(['AC-01', 'AC-02', 'AC-03']);
      // "No" goes away and a new branch comes: the new number is AC-04, retired AC-02 is not reused.
      const defer = { to: 'Defer', label: 'Later', id: 'fd' };
      const fourth = run(review(true, [yes, maybe, defer]), 'en', third.registry);
      expect(fourth.items.map((i) => i.reqId)).toEqual(['AC-01', 'AC-03', 'AC-04']);
      // The retired branch comes back with its old number.
      const fifth = run(review(true, [no, yes]), 'en', fourth.registry);
      expect(fifth.items.map((i) => i.reqId)).toEqual(['AC-02', 'AC-01']);
    });

    it('returns a new registry and leaves the input alone', () => {
      const reg = emptyRegistry();
      const r = run(decision, 'en', reg);
      expect(reg).toEqual(emptyRegistry());
      expect(r.registry.next.AC).toBe(2);
    });

    it('does not mutate the graph', () => {
      const snapshot = JSON.stringify(decision);
      run(decision);
      expect(JSON.stringify(decision)).toBe(snapshot);
    });
  });

  it('derives criteria for each shipped template in both languages', () => {
    for (const id of [
      'leave-request',
      'purchase-order',
      'customer-complaint',
      'employee-onboarding',
      'invoice-approval',
      'it-incident',
    ]) {
      for (const lang of ['en', 'id'] as const) {
        const g = getTemplate(id, lang);
        const r = run(g, lang);
        expect(r.criteria.length, id).toBeGreaterThan(0);
        expect(r.criteria.length, id).toBeLessThanOrEqual(MAX_PATHS);
        for (const item of r.items.filter((i) => i.reqId)) {
          const lines = item.text.split('\n');
          expect(lines[0], id).toMatch(lang === 'en' ? /^Given / : /^Diketahui /);
          expect(item.refs.length, id).toBeGreaterThan(0);
          expect(item.status, id).toBe('ok');
          expect(item.text, id).not.toMatch(/\{\w+\}|undefined/);
        }
      }
    }
  });

  it('gives the leave request one path per outcome', () => {
    const r = run(getTemplate('leave-request', 'en'));
    expect(r.partial).toBe(false);
    expect(r.criteria.length).toBeGreaterThanOrEqual(3);
  });
});

describe('PATHS_TEXT', () => {
  const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

  it('has the same keys and {placeholders} in both languages, none empty', () => {
    expect(Object.keys(PATHS_TEXT.id).sort()).toEqual(Object.keys(PATHS_TEXT.en).sort());
    for (const k of Object.keys(PATHS_TEXT.en) as (keyof typeof PATHS_TEXT.en)[]) {
      expect(PATHS_TEXT.en[k].trim(), k).not.toBe('');
      expect(PATHS_TEXT.id[k].trim(), k).not.toBe('');
      expect(placeholders(PATHS_TEXT.id[k]), k).toEqual(placeholders(PATHS_TEXT.en[k]));
    }
  });
});
