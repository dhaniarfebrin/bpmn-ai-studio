import { describe, expect, it } from 'vitest';
import { build } from './build';
import {
  composeDoc,
  isOutdated,
  metaOptions,
  readiness,
  sameRegistry,
  sectionText,
  withAi,
  withEnabled,
  withKeptAi,
  withKeptOverride,
  withMeta,
  withOverride,
  withoutAi,
  withoutOverride,
} from './compose';
import { richLeaveInput } from './fixtures';
import type { DocModel, DocSection } from './model';
import { assignIds, emptyRegistry } from './ids';
import { emptyReqdoc } from './reqdocRecord';

const built = (): DocModel => {
  const input = richLeaveInput();
  return build(input.graph, input.forms, input.dmn, input.issues, 'en', 'srs', undefined, {
    date: '2026-11-02',
  }).doc;
};
const find = (doc: DocModel, id: string): DocSection => doc.sections.find((s) => s.id === id)!;

describe('composeDoc', () => {
  it('leaves the document as built when nothing is stored', () => {
    const doc = built();
    expect(composeDoc(doc, emptyReqdoc())).toEqual(doc);
  });

  it('applies the stored switch and override, and keeps the derived items', () => {
    const doc = built();
    const state = withOverride(
      withEnabled(emptyReqdoc(), 'nfr', false, true),
      'journey',
      'My journey.',
      find(doc, 'journey').hash
    );
    const out = composeDoc(doc, state);
    expect(find(out, 'nfr').enabled).toBe(false);
    expect(find(out, 'journey').override).toEqual({
      text: 'My journey.',
      baseHash: find(doc, 'journey').hash,
    });
    expect(find(out, 'journey').steps).toEqual(find(doc, 'journey').steps);
    expect(find(out, 'rules').enabled).toBe(true);
  });
});

describe('state changes', () => {
  it('stores a switch only while it differs from the template default', () => {
    const off = withEnabled(emptyReqdoc(), 'nfr', false, true);
    expect(off.sections.nfr).toEqual({ enabled: false });
    expect(withEnabled(off, 'nfr', true, true).sections).toEqual({});
    expect(withEnabled(emptyReqdoc(), 'engine', true, false).sections.engine).toEqual({
      enabled: true,
    });
  });

  it('keeps the other parts of an entry when one part changes', () => {
    const a = withOverride(withEnabled(emptyReqdoc(), 'rules', false, true), 'rules', 'Text', 'h1');
    expect(a.sections.rules).toEqual({
      enabled: false,
      override: { text: 'Text', baseHash: 'h1' },
    });
    expect(withoutOverride(a, 'rules').sections.rules).toEqual({ enabled: false });
  });

  it('treats an empty text as no override', () => {
    const a = withOverride(emptyReqdoc(), 'rules', 'Text', 'h1');
    expect(withOverride(a, 'rules', '  \n', 'h2').sections).toEqual({});
  });

  it('merges the cover fields', () => {
    const a = withMeta(withMeta(emptyReqdoc(), { title: 'A' }), { client: 'B' });
    expect(a.meta).toEqual({ title: 'A', client: 'B' });
  });

  it('does not touch the state it was given', () => {
    const state = emptyReqdoc();
    withOverride(state, 'rules', 'Text', 'h');
    withEnabled(state, 'rules', false, true);
    expect(state).toEqual(emptyReqdoc());
  });
});

describe('outdated overrides', () => {
  it('marks an edit written against another hash, and Keep re-bases it', () => {
    const doc = built();
    const rules = find(doc, 'rules');
    const stale = composeDoc(doc, withOverride(emptyReqdoc(), 'rules', 'Mine.', 'old'));
    expect(isOutdated(find(stale, 'rules'))).toBe(true);
    expect(
      isOutdated(
        find(composeDoc(doc, withOverride(emptyReqdoc(), 'rules', 'Mine.', rules.hash)), 'rules')
      )
    ).toBe(false);

    const kept = withKeptOverride(withOverride(emptyReqdoc(), 'rules', 'Mine.', 'old'), rules);
    expect(kept.sections.rules?.override).toEqual({ text: 'Mine.', baseHash: rules.hash });
  });

  it('goes outdated when the diagram changes what the section is made from', () => {
    const input = richLeaveInput();
    const before = build(input.graph, input.forms, input.dmn, input.issues, 'en', 'srs').doc;
    const renamed = {
      ...input.graph,
      lanes: input.graph.lanes?.map((l, i) => (i === 0 ? { ...l, name: `${l.name} team` } : l)),
    };
    const after = build(renamed, input.forms, input.dmn, input.issues, 'en', 'srs').doc;
    expect(find(after, 'overall').hash).not.toBe(find(before, 'overall').hash);
    const state = withOverride(emptyReqdoc(), 'overall', 'Mine.', find(before, 'overall').hash);
    expect(isOutdated(find(composeDoc(before, state), 'overall'))).toBe(false);
    expect(isOutdated(find(composeDoc(after, state), 'overall'))).toBe(true);
  });
});

describe('readiness', () => {
  it('counts the lines and rows to confirm, the open questions and the outdated edits', () => {
    const doc = built();
    const plain = readiness(composeDoc(doc, emptyReqdoc()));
    expect(plain.confirm).toBeGreaterThan(10);
    expect(plain.questions).toBe(find(doc, 'questions').items.filter((i) => i.reqId).length);
    expect(plain.outdated).toBe(0);
  });

  it('skips sections that are off or rewritten, and counts an outdated edit once', () => {
    const doc = built();
    const all = readiness(composeDoc(doc, emptyReqdoc()));
    const nfr = find(doc, 'nfr').items.filter((i) => i.status === 'confirm').length;
    const state = withOverride(
      withEnabled(emptyReqdoc(), 'nfr', false, true),
      'questions',
      'Mine.',
      'old'
    );
    const out = readiness(composeDoc(doc, state));
    expect(out.outdated).toBe(1);
    expect(out.questions).toBe(0);
    expect(out.confirm).toBeLessThan(all.confirm - nfr + 1);
  });
});

describe('helpers', () => {
  it('turns blank cover fields into nothing', () => {
    expect(metaOptions({ title: ' Plan ', client: '  ', version: '1.0' })).toEqual({
      title: 'Plan',
      version: '1.0',
    });
  });

  it('starts an edit from the lines and table rows of the section', () => {
    const text = sectionText(find(built(), 'journey'));
    expect(text).toContain('- BR-01 Decision');
    expect(text).toContain('- BR-04 | "annual" | <= 5 | "manager"');
  });
});

describe('readiness with steps', () => {
  it('counts the to-confirm lines inside the cards, and not those of an edited section', () => {
    const doc = built();
    const inCards = (doc.sections.find((s) => s.id === 'journey')?.steps ?? []).reduce(
      (n, st) => n + st.items.filter((i) => i.status === 'confirm').length,
      0
    );
    expect(inCards).toBeGreaterThan(0);
    const edited = composeDoc(
      doc,
      withOverride(emptyReqdoc(), 'journey', 'Mine.', find(doc, 'journey').hash)
    );
    expect(readiness(doc).confirm - readiness(edited).confirm).toBeGreaterThanOrEqual(inCards);
  });
});

describe('sameRegistry', () => {
  it('compares numbers, not key order', () => {
    const a = assignIds(assignIds(emptyRegistry(), 'FR', ['x', 'y']).registry, 'Q', ['q']).registry;
    const b = {
      issued: Object.fromEntries(Object.entries(a.issued).reverse()),
      next: Object.fromEntries(Object.entries(a.next).reverse()),
    };
    expect(sameRegistry(a, b)).toBe(true);
    expect(sameRegistry(a, assignIds(a, 'FR', ['z']).registry)).toBe(false);
    expect(sameRegistry(a, emptyRegistry())).toBe(false);
  });
});

describe('applied AI items', () => {
  const prd = (): DocModel => {
    const input = richLeaveInput();
    return build(input.graph, input.forms, input.dmn, input.issues, 'en', 'prd').doc;
  };
  const item = (text: string, status: 'ok' | 'confirm' = 'confirm') => ({
    text,
    refs: [],
    status,
    origin: 'ai' as const,
  });

  it('replace the placeholder of an ai section and follow the derived lines of a mixed one', () => {
    const doc = prd();
    const state = withAi(
      withAi(emptyReqdoc(), 'goals', [item('A goal.')], 'd1'),
      'summary',
      [item('More.', 'ok')],
      'd1'
    );
    const out = composeDoc(doc, state, 'd1');
    expect(find(out, 'goals').items.map((i) => i.text)).toEqual(['A goal.']);
    expect(find(out, 'goals').items[0].origin).toBe('ai');
    const summ = find(out, 'summary').items;
    expect(summ.slice(0, -1)).toEqual(find(doc, 'summary').items);
    expect(summ.at(-1)?.text).toBe('More.');
    expect(find(out, 'goals').ai).toEqual({ outdated: false });
  });

  it('never land in a derived section', () => {
    const doc = prd();
    const out = composeDoc(doc, withAi(emptyReqdoc(), 'rules', [item('Nope.')], 'd1'), 'd1');
    expect(find(out, 'rules')).toEqual(find(doc, 'rules'));
  });

  it('go outdated when the digest changes, and Keep or Remove clears the mark', () => {
    const doc = prd();
    const state = withAi(emptyReqdoc(), 'goals', [item('A goal.')], 'd1');
    expect(isOutdated(find(composeDoc(doc, state, 'd2'), 'goals'))).toBe(true);
    expect(readiness(composeDoc(doc, state, 'd2')).outdated).toBe(1);
    const kept = withKeptAi(state, 'goals', 'd2');
    expect(isOutdated(find(composeDoc(doc, kept, 'd2'), 'goals'))).toBe(false);
    expect(withoutAi(state, 'goals').sections).toEqual({});
  });

  it('count their lines to confirm, and replace an override of the section', () => {
    const doc = prd();
    const before = readiness(composeDoc(doc, emptyReqdoc(), 'd1')).confirm;
    const lines = [item('One.'), item('Two.'), item('Three.', 'ok')];
    const out = readiness(composeDoc(doc, withAi(emptyReqdoc(), 'goals', lines, 'd1'), 'd1'));
    expect(out.confirm).toBe(before - 1 + 2);
    const edited = withOverride(emptyReqdoc(), 'goals', 'Mine.', 'h');
    expect(withAi(edited, 'goals', [item('One.')], 'd1').sections.goals?.override).toBeUndefined();
  });

  it('are kept in the stored shape without the origin', () => {
    const state = withAi(emptyReqdoc(), 'goals', [{ ...item('One.'), reqId: 'X-1' }], 'd1');
    expect(state.sections.goals?.ai).toEqual({
      items: [{ text: 'One.', refs: [], status: 'confirm', reqId: 'X-1' }],
      baseHash: 'd1',
    });
  });
});
