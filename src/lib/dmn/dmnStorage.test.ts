import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DMN_KEY_V1, DMN_SNAPSHOT_KEY_V1 } from '../storageSchema';
import { createDiagram, listDiagrams, markTabStale, resetPageState, scopedKey, setActiveDiagramId } from '../workspace';
import { MAX_DMN_SNAPSHOT_CHARS, MAX_DMN_XML_CHARS } from './dmnRecord';
import {
  clearDmn,
  clearDmnSnapshots,
  countDmnSnapshots,
  getLatestDmnSnapshot,
  isDmnWriteBlocked,
  loadDmn,
  loadDmnTarget,
  pushDmnSnapshot,
  saveDmn,
  undoToDmnSnapshot,
} from './dmnStorage';

const xml = (n: number | string = 1) => `<definitions id="d${n}"><decision id="a${n}"/></definitions>`;
const key = () => scopedKey(DMN_KEY_V1);
const snapKey = () => scopedKey(DMN_SNAPSHOT_KEY_V1);
const stored = () => JSON.parse(localStorage.getItem(key()) as string);

beforeEach(() => {
  localStorage.clear();
  resetPageState();
});
afterEach(() => vi.restoreAllMocks());

describe('save and load', () => {
  it('loads nothing from an empty store', () => {
    expect(loadDmn()).toBeNull();
    expect(loadDmnTarget()).toBeNull();
  });

  it('round-trips the XML with its own target, as a v1 record', () => {
    expect(saveDmn(xml(), 'c7')).toBe(true);
    expect(loadDmn()).toMatchObject({ xml: xml(), target: 'c7' });
    expect(loadDmnTarget()).toBe('c7');
    expect(stored()).toMatchObject({ version: 1, xml: xml(), target: 'c7' });
    saveDmn(xml(2), 'c8');
    expect(loadDmnTarget()).toBe('c8');
  });

  it('keeps decisions of other diagrams apart', () => {
    saveDmn(xml(), 'none');
    const other = createDiagram('Other');
    setActiveDiagramId(other.id);
    resetPageState();
    expect(loadDmn()).toBeNull();
    expect(localStorage.getItem(scopedKey(DMN_KEY_V1, 'default'))).not.toBeNull();
  });

  it('touches the diagram on save', () => {
    const before = listDiagrams()[0].updatedAt;
    saveDmn(xml(), 'none');
    expect(listDiagrams()[0].updatedAt).not.toBe(before);
  });

  it('clears the record', () => {
    saveDmn(xml(), 'none');
    clearDmn();
    expect(localStorage.getItem(key())).toBeNull();
  });

  it('returns false instead of throwing when the store is full', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    expect(saveDmn(xml(), 'none')).toBe(false);
  });

  it('writes nothing once the tab is stale', () => {
    markTabStale();
    expect(saveDmn(xml(), 'none')).toBe(false);
    expect(localStorage.getItem(key())).toBeNull();
  });

  it('refuses an empty document and one over the size cap, and keeps the stored one', () => {
    saveDmn(xml(), 'none');
    expect(saveDmn('', 'none')).toBe(false);
    expect(saveDmn(`<definitions>${'x'.repeat(MAX_DMN_XML_CHARS)}</definitions>`, 'none')).toBe(false);
    expect(loadDmn()?.xml).toBe(xml());
  });

  it('drops a corrupt or incomplete record to empty and overwrites it on the next save', () => {
    localStorage.setItem(key(), '{nope');
    expect(loadDmn()).toBeNull();
    localStorage.setItem(key(), JSON.stringify({ version: 1, xml: xml(), target: 'camunda' }));
    expect(loadDmn()).toBeNull();
    localStorage.setItem(key(), JSON.stringify({ version: 1, xml: '', target: 'c7' }));
    expect(loadDmn()).toBeNull();
    expect(saveDmn(xml(), 'c7')).toBe(true);
    expect(loadDmn()?.target).toBe('c7');
  });
});

describe('newer versions', () => {
  it('shows nothing and writes nothing when the record is from a newer build', () => {
    const raw = JSON.stringify({ version: 2, xml: '<x/>', target: 'c7', extra: true });
    localStorage.setItem(key(), raw);
    expect(loadDmn()).toBeNull();
    expect(isDmnWriteBlocked()).toBe(true);
    expect(saveDmn(xml(), 'none')).toBe(false);
    clearDmn();
    expect(localStorage.getItem(key())).toBe(raw);
  });

  it('treats a dmn.v2 key next to this diagram as a newer build, not one of another diagram', () => {
    localStorage.setItem(scopedKey('bpmn-studio.dmn.v2', 'other'), '{}');
    expect(isDmnWriteBlocked()).toBe(false);
    localStorage.setItem('bpmn-studio.dmn.v2', '{}');
    expect(isDmnWriteBlocked()).toBe(true);
    expect(saveDmn(xml(), 'none')).toBe(false);
  });

  it('leaves a newer snapshot record alone', () => {
    saveDmn(xml(), 'none');
    const raw = JSON.stringify({ version: 2, snapshots: [{ xml: '<x/>', at: 'a', label: '' }] });
    localStorage.setItem(snapKey(), raw);
    expect(countDmnSnapshots()).toBe(0);
    expect(pushDmnSnapshot('x')).toBe(0);
    clearDmnSnapshots();
    expect(localStorage.getItem(snapKey())).toBe(raw);
  });

  it('treats a dmnSnapshots.v2 key as newer too', () => {
    saveDmn(xml(), 'none');
    localStorage.setItem('bpmn-studio.dmnSnapshots.v2', '{}');
    pushDmnSnapshot();
    expect(localStorage.getItem(snapKey())).toBeNull();
  });
});

describe('snapshots', () => {
  it('does nothing without a document', () => {
    expect(pushDmnSnapshot('x')).toBe(0);
    expect(localStorage.getItem(snapKey())).toBeNull();
  });

  it('stores { label, xml, at } and skips a copy of the latest', () => {
    saveDmn(xml(1), 'none');
    expect(pushDmnSnapshot('before ai')).toBe(1);
    expect(pushDmnSnapshot('again')).toBe(1);
    expect(getLatestDmnSnapshot()).toMatchObject({ label: 'before ai', xml: xml(1) });
    expect(typeof getLatestDmnSnapshot()?.at).toBe('string');
  });

  it('keeps the newest 5', () => {
    for (let i = 1; i <= 7; i++) {
      saveDmn(xml(i), 'none');
      pushDmnSnapshot(`s${i}`);
    }
    expect(countDmnSnapshots()).toBe(5);
    expect(getLatestDmnSnapshot()?.label).toBe('s7');
    expect(JSON.parse(localStorage.getItem(snapKey())!).snapshots[0].label).toBe('s3');
  });

  it('drops the oldest when the char budget is spent', () => {
    const big = (n: number) => `<definitions id="${n}">${'x'.repeat(Math.floor(MAX_DMN_SNAPSHOT_CHARS / 2) - 100)}</definitions>`;
    for (let i = 1; i <= 3; i++) {
      saveDmn(big(i), 'none');
      pushDmnSnapshot(`s${i}`);
    }
    expect(countDmnSnapshots()).toBe(2);
    expect(getLatestDmnSnapshot()?.label).toBe('s3');
  });

  it('undo restores the XML, keeps the current target, and drops the snapshot', () => {
    saveDmn(xml(1), 'c7');
    pushDmnSnapshot('before');
    saveDmn(xml(2), 'c8');
    expect(undoToDmnSnapshot()).toBe(xml(1));
    expect(loadDmn()).toMatchObject({ xml: xml(1), target: 'c8' });
    expect(countDmnSnapshots()).toBe(0);
    expect(undoToDmnSnapshot()).toBeNull();
  });

  it('undo keeps the snapshot when the write is refused', () => {
    saveDmn(xml(1), 'none');
    pushDmnSnapshot('before');
    saveDmn(xml(2), 'none');
    markTabStale();
    expect(undoToDmnSnapshot()).toBeNull();
    expect(countDmnSnapshots()).toBe(1);
  });

  it('retries with only the newest snapshot when the store is full', () => {
    saveDmn(xml(1), 'none');
    pushDmnSnapshot('a');
    saveDmn(xml(2), 'none');
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (k === snapKey() && JSON.parse(v).snapshots.length > 1) throw new DOMException('Quota', 'QuotaExceededError');
      return real.call(this, k, v);
    });
    expect(pushDmnSnapshot('b')).toBe(1);
    expect(getLatestDmnSnapshot()?.label).toBe('b');
  });

  it('clears the snapshots', () => {
    saveDmn(xml(), 'none');
    pushDmnSnapshot();
    clearDmnSnapshots();
    expect(localStorage.getItem(snapKey())).toBeNull();
  });
});
