import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveDmn, loadDmn, pushDmnSnapshot } from '@/lib/dmn/dmnStorage';
import { resetPageState } from '@/lib/workspace';
import { getTemplate } from '@/features/chat/templates';
import { useAppStore } from '@/store/useAppStore';
import { countDecisions, currentDmnTarget, useDmnStore } from './dmnStore';

const xml = (n = 1) =>
  `<definitions id="d${n}"><decision id="a${n}"/><decision id="b${n}"><decisionTable id="t${n}"/></decision></definitions>`;

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  useAppStore.setState({ richGraph: null });
  useDmnStore.setState(useDmnStore.getInitialState());
});
afterEach(() => vi.restoreAllMocks());

describe('countDecisions', () => {
  it('counts decision elements, with or without a prefix, and not their parts', () => {
    expect(countDecisions(xml())).toBe(2);
    expect(countDecisions('<dmn:definitions><dmn:decision id="a"/><dmn:decisionService id="s"/></dmn:definitions>')).toBe(1);
    expect(countDecisions('<definitions><decision id="a"></decision></definitions>')).toBe(1);
  });

  it('ignores commented-out decisions and has no decisions to count in nothing', () => {
    expect(countDecisions('<definitions><!-- <decision id="a"/> --></definitions>')).toBe(0);
    expect(countDecisions(null)).toBe(0);
    expect(countDecisions('')).toBe(0);
  });
});

describe('reload', () => {
  it('mirrors the stored record: document, engine, count and snapshots', () => {
    saveDmn(xml(), 'c7');
    saveDmn(xml(2), 'c7');
    pushDmnSnapshot('before AI');
    useDmnStore.getState().reload();
    expect(useDmnStore.getState()).toMatchObject({ xml: xml(2), target: 'c7', count: 2, snapshotCount: 1 });
  });

  it('shows nothing for a diagram without decisions', () => {
    useDmnStore.getState().reload();
    expect(useDmnStore.getState()).toMatchObject({ xml: null, target: 'none', count: 0, snapshotCount: 0 });
  });
});

describe('replaceXml', () => {
  it('stores the document and tells the editor to show it again', () => {
    const before = useDmnStore.getState().revision;
    expect(useDmnStore.getState().replaceXml(xml(), 'c8', 'a1')).toBe(true);
    expect(loadDmn()).toMatchObject({ xml: xml(), target: 'c8' });
    expect(useDmnStore.getState()).toMatchObject({ xml: xml(), count: 2, revision: before + 1, focusId: 'a1' });
  });

  it('keeps the editor as it is when the write is refused', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const before = useDmnStore.getState().revision;
    expect(useDmnStore.getState().replaceXml(xml(), 'none')).toBe(false);
    expect(useDmnStore.getState()).toMatchObject({ saveFailed: true, revision: before, xml: null });
  });
});

describe('commitEdit', () => {
  it('stores what the editor saved without asking it to show the document again', () => {
    useDmnStore.getState().replaceXml(xml(), 'none');
    const revision = useDmnStore.getState().revision;
    expect(useDmnStore.getState().commitEdit(xml(2))).toBe(true);
    expect(loadDmn()?.xml).toBe(xml(2));
    expect(useDmnStore.getState()).toMatchObject({ xml: xml(2), revision, saveFailed: false });
  });

  it('flags a refused write, and clears the flag with the next good one', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(useDmnStore.getState().commitEdit(xml())).toBe(false);
    expect(useDmnStore.getState().saveFailed).toBe(true);
    spy.mockRestore();
    expect(useDmnStore.getState().commitEdit(xml())).toBe(true);
    expect(useDmnStore.getState().saveFailed).toBe(false);
  });
});

describe('currentDmnTarget', () => {
  it('is plain DMN without a process or stored decisions', () => {
    expect(currentDmnTarget()).toBe('none');
  });

  it('follows the stored decisions without a process', () => {
    saveDmn(xml(), 'c8');
    expect(currentDmnTarget()).toBe('c8');
  });

  it('lets the process win over the stored decisions', () => {
    saveDmn(xml(), 'c8');
    useAppStore.setState({ richGraph: { ...getTemplate('leave-request', 'en'), target: 'c7' } });
    expect(currentDmnTarget()).toBe('c7');
  });
});

describe('notices', () => {
  it('numbers each one, so the same text shown twice is a new notice', () => {
    const { setNotice } = useDmnStore.getState();
    setNotice({ tone: 'info', text: 'a' });
    const first = useDmnStore.getState().notice?.id;
    setNotice({ tone: 'info', text: 'a' });
    expect(useDmnStore.getState().notice?.id).not.toBe(first);
    setNotice(null);
    expect(useDmnStore.getState().notice).toBeNull();
  });
});

describe('selected', () => {
  const item = { id: 'r2', kind: 'rule' as const, name: '', decisionName: 'Risk', row: 2 };

  it('holds what the editor reports, and keeps the same array for the same items', () => {
    useDmnStore.getState().setSelected([item]);
    const first = useDmnStore.getState().selected;
    expect(first).toEqual([item]);
    useDmnStore.getState().setSelected([{ ...item }]);
    expect(useDmnStore.getState().selected).toBe(first);
  });

  it('is forgotten when the editor goes away', () => {
    const api = { open: vi.fn(), undo: vi.fn(), redo: vi.fn(), flush: vi.fn(), setDecisionId: vi.fn(), deselect: vi.fn() };
    useDmnStore.getState().setApi(api);
    useDmnStore.getState().setSelected([item]);
    useDmnStore.getState().setApi(null);
    expect(useDmnStore.getState().selected).toEqual([]);
  });
});

describe('rows the AI changed', () => {
  it('are held until the next replace, a new set or the workspace closing', () => {
    saveDmn('<definitions id="d"/>', 'none');
    const store = useDmnStore.getState();
    store.setChangedRules(['Rule_1']);
    expect(useDmnStore.getState().changedRules).toEqual(['Rule_1']);
    store.replaceXml('<definitions id="e"/>', 'none');
    expect(useDmnStore.getState().changedRules).toEqual([]);
    store.setChangedRules(['Rule_2']);
    store.closeWorkspace();
    expect(useDmnStore.getState().changedRules).toEqual([]);
  });
});

describe('offer', () => {
  it('holds the decisions to write again and is cleared with null', () => {
    const run = vi.fn();
    useDmnStore.getState().setOffer({ steps: [{ name: 'Risk' }], run });
    expect(useDmnStore.getState().offer).toEqual({ steps: [{ name: 'Risk' }], run });
    useDmnStore.getState().setOffer(null);
    expect(useDmnStore.getState().offer).toBeNull();
  });
});
