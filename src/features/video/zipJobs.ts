import type { VideoJob } from './videoStore';

/**
 * Packs the finished videos into one zip. MP4/WebM are already compressed, so entries are stored (level 0).
 * `nameFor` gives the file name of a job; a repeated name gets a counter so no entry replaces another.
 */
export async function zipJobs(
  jobs: VideoJob[],
  nameFor: (job: VideoJob) => string
): Promise<Blob> {
  const { zipSync } = await import('fflate');
  const files: Record<string, Uint8Array> = {};
  for (const job of jobs) {
    if (job.status !== 'done' || !job.blob) continue;
    let name = nameFor(job);
    for (let n = 2; name in files; n++) name = name.replace(/(\.[^.]+)?$/, `-${n}$1`);
    files[name] = new Uint8Array(await job.blob.arrayBuffer());
  }
  const zipped = zipSync(files, { level: 0 });
  return new Blob([zipped.buffer as ArrayBuffer], { type: 'application/zip' });
}
