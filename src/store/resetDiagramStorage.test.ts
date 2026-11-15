import { beforeEach, describe, expect, it } from 'vitest';
import { ARRANGED_STORAGE_KEY } from '@/lib/arrangedByHand';
import { clearDiagramStorage } from './resetDiagramStorage';
import {
  DMN_KEY_V1,
  DMN_SNAPSHOT_KEY_V1,
  FORM_SNAPSHOT_KEY_V1,
  SNAPSHOT_KEY_V1,
  SNAPSHOT_KEY_V2,
  SYNC_KEY_V1,
} from '@/lib/storageSchema';
import { SCOPED_BASE_KEYS, resetPageState, scopedKey } from '@/lib/workspace';

// Kept on purpose through a reset: the chat is cleared by the chat itself (resetEpoch), the decisions have
// their own "also delete decisions" choice, the undo snapshots keep restore working (KNOWN-ISSUES D1), and
// the hand-arranged flag is rewritten to '0' rather than removed. The sync state (cloud id and rev) is
// bookkeeping about the server copy: forgetting it on a reset would upload the diagram again as a duplicate.
const KEPT = new Set([
  'bpmn-studio.chat.v1',
  ARRANGED_STORAGE_KEY,
  DMN_KEY_V1,
  DMN_SNAPSHOT_KEY_V1,
  SNAPSHOT_KEY_V1,
  SNAPSHOT_KEY_V2,
  FORM_SNAPSHOT_KEY_V1,
  SYNC_KEY_V1,
]);

beforeEach(() => {
  localStorage.clear();
  resetPageState();
});

describe('clearDiagramStorage', () => {
  it('leaves no per-diagram key behind except the ones kept on purpose', () => {
    for (const base of SCOPED_BASE_KEYS) localStorage.setItem(scopedKey(base), '"x"');

    clearDiagramStorage();

    const left = SCOPED_BASE_KEYS.filter((base) => localStorage.getItem(scopedKey(base)) !== null);
    expect(left.filter((base) => !KEPT.has(base))).toEqual([]);
    expect(localStorage.getItem(scopedKey(ARRANGED_STORAGE_KEY))).toBe('0');
  });
});
