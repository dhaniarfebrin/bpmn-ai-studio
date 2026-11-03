import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Scenario } from '@/lib/video/types';

const gates: { resolve: () => void; reject: (e: Error) => void }[] = [];
vi.mock('./geometry', () => ({ loadGeometry: async () => ({}) }));
vi.mock('./encode', () => ({
  encodeScenario: (o: { signal: AbortSignal }) =>
    new Promise((resolve, reject) => {
      gates.push({ resolve: () => resolve({ blob: new Blob(['x']), container: 'mp4', audio: false }), reject });
      o.signal.addEventListener('abort', () => reject(new Error('cancelled')));
    }),
}));

import { cancelRender, runVideos, type RunRequest } from './queue';
import { useVideoStore } from './videoStore';

const req = (id: string): RunRequest => ({
  modeler: {} as RunRequest['modeler'],
  scenarios: [{ id, title: id } as Scenario],
  lanes: [],
  processName: 'P',
  height: 720,
  fps: 30,
  sfx: false,
  ai: false,
  model: '',
  lang: 'English',
  tr: (k) => k,
});
const tick = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  gates.length = 0;
  useVideoStore.setState({ running: false, jobs: [], usage: null, notice: null });
});

describe('runVideos', () => {
  it('lets the late cleanup of a cancelled run leave the newer run alone', async () => {
    const first = runVideos(req('a'));
    await tick();
    cancelRender();
    const second = runVideos(req('b'));
    await tick();
    await first;
    expect(useVideoStore.getState().running).toBe(true);
    expect(useVideoStore.getState().jobs.map((j) => [j.id, j.status])).toEqual([['b', 'rendering']]);
    gates[gates.length - 1].resolve();
    await second;
    expect(useVideoStore.getState().running).toBe(false);
    expect(useVideoStore.getState().jobs[0].status).toBe('done');
  });
});
