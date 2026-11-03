import type { Scenario, Tr } from '@/lib/video/types';
import { synthAudio } from './audio';
import type { Geometry } from './geometry';
import { makeRenderer, timeline } from './renderer';

/** mediabunny is large, so it loads when the first video is encoded, never with the app. */

export interface EncodeOptions {
  scenario: Scenario;
  geo: Geometry;
  lanes: { id: string; name: string }[];
  processName: string;
  width: number;
  height: number;
  fps: number;
  sfx: boolean;
  tr: Tr;
  signal?: AbortSignal;
  /** 0..1 */
  onProgress?: (fraction: number) => void;
}

export interface EncodedVideo {
  blob: Blob;
  container: 'mp4' | 'webm';
  /** False when the audio was asked for but no encoder could write it. */
  audio: boolean;
}

const ABORT = 'Rendering was cancelled.';

/** True when the browser can encode video at all (WebCodecs); the menu item is hidden otherwise. */
export const canEncode = (): boolean => typeof VideoEncoder !== 'undefined';

/** Renders the scenario frame by frame into an MP4 (WebM where MP4 has no usable codec). */
export async function encodeScenario(opts: EncodeOptions): Promise<EncodedVideo> {
  const { width, height, fps, scenario } = opts;
  const mb = await import('mediabunny');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas is available.');
  const renderer = makeRenderer({
    ctx, width, height, geo: opts.geo, lanes: opts.lanes, processName: opts.processName, scenario, tr: opts.tr,
  });
  const { scenes, total } = timeline(scenario);

  const pick = async (format: InstanceType<typeof mb.Mp4OutputFormat> | InstanceType<typeof mb.WebMOutputFormat>) => {
    const video = await mb.getFirstEncodableVideoCodec(format.getSupportedVideoCodecs(), { width, height });
    const audio = opts.sfx
      ? await mb.getFirstEncodableAudioCodec(format.getSupportedAudioCodecs(), { numberOfChannels: 2, sampleRate: 48000 })
      : null;
    return { video, audio };
  };
  let format: InstanceType<typeof mb.Mp4OutputFormat> | InstanceType<typeof mb.WebMOutputFormat> = new mb.Mp4OutputFormat();
  let container: 'mp4' | 'webm' = 'mp4';
  let codecs = await pick(format);
  if (!codecs.video) {
    format = new mb.WebMOutputFormat();
    container = 'webm';
    codecs = await pick(format);
  }
  if (!codecs.video) throw new Error('This browser cannot encode video.');

  const target = new mb.BufferTarget();
  const output = new mb.Output({ format, target });
  const videoSource = new mb.CanvasSource(canvas, { codec: codecs.video, bitrate: mb.QUALITY_HIGH });
  output.addVideoTrack(videoSource, { frameRate: fps });
  let audioSource: InstanceType<typeof mb.AudioBufferSource> | null = null;
  if (codecs.audio) {
    audioSource = new mb.AudioBufferSource({ codec: codecs.audio, bitrate: mb.QUALITY_HIGH });
    output.addAudioTrack(audioSource);
  }
  try {
    await output.start();
    if (audioSource) {
      const cues = scenes.flatMap((s) => s.cues.map((c) => ({ ...c, t: c.t + s.t0 })));
      if (opts.signal?.aborted) throw new Error(ABORT);
      const audio = await synthAudio(cues, total);
      if (opts.signal?.aborted) throw new Error(ABORT);
      await audioSource.add(audio);
      audioSource.close();
    }
    const frames = Math.round(total * fps);
    for (let i = 0; i < frames; i++) {
      if (opts.signal?.aborted) throw new Error(ABORT);
      renderer.drawFrame(i / fps);
      await videoSource.add(i / fps, 1 / fps);
      if (i % 5 === 0) opts.onProgress?.(i / frames);
      // The encoder queue applies backpressure through `add`; this keeps the page responsive between frames.
      if (i % 15 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    videoSource.close();
    await output.finalize();
  } catch (error) {
    await output.cancel().catch(() => undefined);
    throw error;
  }
  opts.onProgress?.(1);
  const buffer = target.buffer;
  if (!buffer) throw new Error('The video could not be written.');
  const blob = new Blob([buffer], { type: container === 'mp4' ? 'video/mp4' : 'video/webm' });
  // The blob owns the bytes now; drop the target's reference so the buffer can be collected.
  target.buffer = null;
  return {
    blob,
    container,
    audio: !!audioSource,
  };
}
