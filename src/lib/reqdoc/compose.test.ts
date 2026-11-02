import { describe, expect, it } from 'vitest';
import { build } from './build';
import {
  composeDoc,
  isOutdated,
  metaOptions,
  readiness,
  sameRegistry,
  sectionText,
  withEnabled,
  withKeptOverride,
  withMeta,
  withOverride,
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
      'rules',
      'My rules.',
      find(doc, 'rules').hash
    );
    const out = composeDoc(doc, state);
    expect(find(out, 'nfr').enabled).toBe(false);
    expect(find(out, 'rules').override).toEqual({
      text: 'My rules.',
      baseHash: find(doc, 'rules').hash,
    });
    expect(find(out, 'rules').items).toEqual(find(doc, 'rules').items);
    expect(find(out, 'functional').enabled).toBe(true);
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
    const text = sectionText(find(built(), 'rules'));
    expect(text).toContain('- BR-01 Decision');
    expect(text).toContain('- BR-04 | "annual" | <= 5 | "manager"');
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
