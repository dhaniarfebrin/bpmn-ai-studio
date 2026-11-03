import type { Cue } from '@/lib/video/types';

/** The sound effects of a video, synthesised offline from the cues of its scenes (no audio files, nothing to load). */
export async function synthAudio(cues: readonly Cue[], duration: number, sampleRate = 48000): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.ceil(duration * sampleRate), sampleRate);
  const master = ctx.createGain();
  master.gain.value = 0.7;
  master.connect(ctx.destination);
  const noiseBuffer = ctx.createBuffer(1, sampleRate, sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

  const osc = (t: number, f0: number, f1: number, dur: number, vol: number, type: OscillatorType = 'sine') => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.05);
  };
  const noise = (t: number, dur: number, type: BiquadFilterType, f0: number, f1: number, vol: number, q = 1) => {
    const s = ctx.createBufferSource();
    s.buffer = noiseBuffer;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(master);
    s.start(t);
    s.stop(t + dur + 0.05);
  };

  for (const c of cues) {
    if (c.t >= duration) continue;
    if (c.kind === 'whoosh') noise(c.t, c.d ?? 0.45, 'bandpass', 500, 2600, 0.1, 1.2);
    else if (c.kind === 'pop') osc(c.t, 560, 320, 0.14, 0.18);
    else if (c.kind === 'click') noise(c.t, 0.03, 'highpass', 2800, 3000, 0.12);
    else if (c.kind === 'tick') osc(c.t, 900, 900, 0.06, 0.1, 'triangle');
    else if (c.kind === 'ding') {
      osc(c.t, 988, 988, 0.5, 0.12);
      osc(c.t + 0.08, 1480, 1480, 0.5, 0.07);
    } else if (c.kind === 'chime') {
      osc(c.t, 784, 784, 0.9, 0.13);
      osc(c.t + 0.1, 1175, 1175, 0.9, 0.1);
      osc(c.t + 0.2, 1568, 1568, 0.9, 0.08);
    }
  }
  return ctx.startRendering();
}
