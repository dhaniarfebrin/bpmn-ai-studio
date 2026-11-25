import { describe, expect, it } from 'vitest';
import { SYNC_KEY_V1 } from '../storageSchema';
import { WORKSPACE_ACTIVE_KEY, WORKSPACE_ENTRY_PREFIX, WORKSPACE_STORAGE_KEY, scopedKey } from '../workspace';
import { DELETES_KEY, META_KEY, SYNC_REFRESH_PREFIXES } from './syncState';

describe('SYNC_REFRESH_PREFIXES', () => {
  it('S1: covers every key a sync pass reads', () => {
    const keys = [META_KEY, DELETES_KEY, SYNC_KEY_V1, scopedKey(SYNC_KEY_V1, 'x'), WORKSPACE_STORAGE_KEY, WORKSPACE_ENTRY_PREFIX + 'x', WORKSPACE_ACTIVE_KEY];
    for (const key of keys) expect(SYNC_REFRESH_PREFIXES.filter((p) => key.startsWith(p))).toHaveLength(1);
  });
});
