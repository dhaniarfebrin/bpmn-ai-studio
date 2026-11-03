import { create } from 'zustand';
import type { Detail } from '@/lib/video/types';

export type JobStatus = 'pending' | 'rendering' | 'done' | 'error';

export interface VideoJob {
  id: string;
  title: string;
  status: JobStatus;
  /** 0..1 while rendering. */
  progress: number;
  /** Narration was asked for and the model wrote at least one caption. */
  narrated: boolean;
  blob?: Blob;
  container?: 'mp4' | 'webm';
  /** Audio was asked for but this browser could not encode any. */
  noAudio?: boolean;
  error?: string;
}

/** What a finished run really used, from the session counters of the app store. */
export interface RunUsage {
  input: number;
  output: number;
  /** USD; null when a call had no verified price. */
  cost: number | null;
}

/**
 * State of the video export dialog. Light on purpose: the top bar and the host read it, so nothing here may
 * pull in the renderer or the encoder (they load when a video is rendered).
 */
interface VideoStore {
  open: boolean;
  openDialog: () => void;
  closeDialog: () => void;
  /** Scenario ids the user ticked; empty until the first selection (the dialog starts with the main one). */
  selected: string[] | null;
  /** Decision id to the flow chosen for the main path. */
  choices: Record<string, string>;
  detail: Detail;
  height: 720 | 1080;
  fps: 30 | 60;
  sfx: boolean;
  ai: boolean;
  /** Offer the requirements overview video (made from the requirements document). */
  withRequirements: boolean;
  setOptions: (patch: Partial<Pick<VideoStore, 'selected' | 'choices' | 'detail' | 'height' | 'fps' | 'sfx' | 'ai' | 'withRequirements'>>) => void;
  running: boolean;
  jobs: VideoJob[];
  usage: RunUsage | null;
  /** Why nothing started or what stopped the run. */
  notice: string | null;
  setRun: (patch: Partial<Pick<VideoStore, 'running' | 'jobs' | 'usage' | 'notice'>>) => void;
  patchJob: (id: string, patch: Partial<VideoJob>) => void;
}

export const useVideoStore = create<VideoStore>()((set) => ({
  open: false,
  openDialog: () => set({ open: true }),
  closeDialog: () => set({ open: false }),
  selected: null,
  choices: {},
  detail: 'summary',
  height: 720,
  fps: 30,
  sfx: true,
  ai: false,
  withRequirements: false,
  setOptions: (patch) => set(patch),
  running: false,
  jobs: [],
  usage: null,
  notice: null,
  setRun: (patch) => set(patch),
  patchJob: (id, patch) =>
    set((s) => ({ jobs: s.jobs.map((j) => (j.id === id ? { ...j, ...patch } : j)) })),
}));
