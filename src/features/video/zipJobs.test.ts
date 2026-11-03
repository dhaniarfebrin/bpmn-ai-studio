import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { VideoJob } from './videoStore';
import { zipJobs } from './zipJobs';

const job = (id: string, body: string, over: Partial<VideoJob> = {}): VideoJob => ({
  id,
  title: id,
  status: 'done',
  progress: 1,
  narrated: false,
  blob: new Blob([body]),
  container: 'mp4',
  ...over,
});

describe('zipJobs', () => {
  it('stores the finished videos under the given names and round trips them', async () => {
    const zip = await zipJobs([job('a', 'AAA'), job('b', 'BBB')], (j) => `${j.id}.mp4`);
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    expect(Object.keys(files).sort()).toEqual(['a.mp4', 'b.mp4']);
    expect(strFromU8(files['a.mp4'])).toBe('AAA');
    expect(strFromU8(files['b.mp4'])).toBe('BBB');
  });

  it('skips jobs that are not done and keeps same-named files apart', async () => {
    const zip = await zipJobs(
      [job('a', '1'), job('b', '2'), job('c', 'x', { status: 'error', blob: undefined })],
      () => 'v.mp4'
    );
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    expect(Object.keys(files).sort()).toEqual(['v-2.mp4', 'v.mp4']);
  });
});
