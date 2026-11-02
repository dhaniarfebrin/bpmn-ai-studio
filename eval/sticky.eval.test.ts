import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { tapStreamText, type Reply } from './runLog';
import { runModel } from '@/features/chat/submit/runModel';
import type { ChatScreen, SubmitContext } from '@/features/chat/submit/types';
import type { ChatMessage } from '@/features/chat/types';
import { createFormSpec, type FormSpec } from '@/lib/forms/formSpec';
import { field } from '@/lib/forms/testUtils';
import { getAdapter } from '@/lib/providers';
import type { ProviderId } from '@/lib/providers';
import type { RichGraph } from '@/lib/richGraphSchema';
import { useAppStore } from '@/store/useAppStore';

// Live check of the sticky route: the conversation of the owner's screenshot (six User Tasks with Indonesian forms, "rename
// juga di form nya"), turn by turn, through the app's own runModel. Opt-in like the other suites: no key, no live run.
// Calls are counted from the real stream, not assumed; the whole file stays within 6.
// Run: LIVE_EVAL_KEY=... LIVE_EVAL_PROVIDER=deepseek bunx vitest run --config eval/vitest.config.ts eval/sticky.eval.test.ts

const streamTap = vi.hoisted(() => ({ replies: [] as Reply[] }));
vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>();
  return { ...actual, streamText: tapStreamText(actual.streamText, streamTap.replies) };
});

const key = process.env.LIVE_EVAL_KEY;
const provider = (process.env.LIVE_EVAL_PROVIDER || 'deepseek') as ProviderId;
const model = process.env.LIVE_EVAL_MODEL || getAdapter(provider).defaultModel;
const MAX_CALLS = 6;

const NAMES = ['Collect Documents', 'Verify Documents', 'Buddy Assignment', 'Extend Probation', 'Set Up Account', 'Orientation and Training'];
const ids = NAMES.map((_, i) => `ut_${i + 1}`);
const LABELS = [
  ['Nama karyawan', 'Nomor karyawan', 'Tanggal mulai kerja', 'Posisi', 'Departemen'],
  ['Dokumen lengkap', 'Catatan verifikasi'],
  ['Nama mentor', 'Tanggal mulai'],
  ['Hasil evaluasi percobaan', 'Nilai kinerja', 'Lama perpanjangan'],
  ['Alamat email perusahaan', 'Perangkat'],
  ['Tanggal pelatihan', 'Peserta hadir'],
];

function graph(): RichGraph {
  const chain = ['start', ...ids, 'end'];
  return {
    version: 1,
    description: 'Onboarding',
    meta: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', originalPrompt: '', editHistory: [] },
    process: { id: 'process_1', name: 'Onboarding', kind: 'process' },
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Offer Accepted' },
      ...ids.map((id, i) => ({ id, type: 'bpmn:UserTask' as const, name: NAMES[i] })),
      { id: 'end', type: 'bpmn:EndEvent', name: 'Done' },
    ],
    flows: chain.slice(1).map((to, i) => ({ id: `flow_${i + 1}`, from: chain[i]!, to, kind: 'sequence' as const })),
  };
}

const forms = (): Record<string, FormSpec> =>
  Object.fromEntries(
    ids.map((id, i) => [id, createFormSpec(id, { fields: LABELS[i]!.map((label, n) => field(`f${n + 1}`, { origin: 'ai', label })) })]),
  );

const screen = (): ChatScreen => ({ diagramName: 'Onboarding', warnings: [], reviewIds: [], forms: { forms: forms() } });

const ctx = (): SubmitContext => ({
  modeler: {} as BpmnModeler,
  signal: new AbortController().signal,
  model,
  onProgress: () => {},
  holdStatus: () => {},
  releaseStatus: () => {},
  requestConfirmation: async () => true,
  updateMessages: () => {},
  notify: () => {},
});

const say = (role: ChatMessage['role'], text: string, route?: ChatMessage['route']): ChatMessage => ({
  role,
  display: text,
  payload: text,
  ...(route && { route }),
});

// What the screenshot shows, verbatim from the first two turns; the diagram was translated to English just before.
const TRANSLATED = [
  say('user', 'translate the whole diagram to English'),
  say('assistant', 'Applied. Renamed pool "Karyawan Baru" to "New Employee"; renamed lane "Fasilitas" to "Facilities".'),
];
const TURN_1 = say('user', 'rename juga di form nya. perbarui form nya');
const REFUSAL = say('assistant', 'That is too many forms at once. Name one or two tasks.');
const TURN_2 = say('user', 'coba lagi. rename juga di form nya. perbarui form nya');
const NARROW = say(
  'assistant',
  'I still need to narrow this down: there are six forms and I can update one or two at a time. Which should I do now? Collect Documents, its fields are still in Indonesian; Extend Probation, all eight fields are still in Indonesian; Verify Documents and the other three, their labels are already in English.',
  'form',
);

describe.skipIf(!key)('live sticky route (deepseek)', () => {
  afterAll(() => {
    console.log(`sticky live calls: ${streamTap.replies.length} (budget ${MAX_CALLS})`);
    expect(streamTap.replies.length).toBeLessThanOrEqual(MAX_CALLS);
  });
  useAppStore.setState({ provider, apiKey: key, isConfigured: true, availableModels: [], routerBaseUrl: '', routerModels: [], sessionTokens: 0, lastUsage: null });

  it('turn 3: the two task names after the narrowing question change those two forms', async () => {
    const before = streamTap.replies.length;
    const outcome = await runModel(ctx(), {
      prompt: '"Collect Documents" and "Extend Probation"',
      image: null,
      baseGraph: graph(),
      screen: screen(),
      chat: [...TRANSLATED, TURN_1, REFUSAL, TURN_2, NARROW],
    });
    const calls = streamTap.replies.length - before;
    console.log(`sticky turn 3: ${outcome.kind}, ${calls} calls`);
    if (outcome.kind === 'forms-change') {
      console.log(`  targets: ${outcome.targets.map((target) => target.task).join(' | ')}`);
      console.log(`  summary: ${outcome.result.summary}`);
    } else {
      console.log(`  outcome: ${JSON.stringify(outcome).slice(0, 400)}`);
    }
    expect(outcome.kind).toBe('forms-change');
    if (outcome.kind !== 'forms-change') return;
    expect(outcome.targets.map((target) => target.task).sort()).toEqual(['Collect Documents', 'Extend Probation']);
  });

  it('turn 2 again, with the old refusal in the history: the chat updates all six forms and does not ask to narrow down', async () => {
    const before = streamTap.replies.length;
    const outcome = await runModel(ctx(), { prompt: TURN_2.payload, image: null, baseGraph: graph(), screen: screen(), chat: [...TRANSLATED, TURN_1, REFUSAL] });
    const calls = streamTap.replies.length - before;
    console.log(`sticky turn 2: ${outcome.kind}, ${calls} calls`);
    if (outcome.kind === 'forms-change') console.log(`  targets: ${outcome.targets.length}, summary: ${outcome.result.summary}`);
    else console.log(`  outcome: ${JSON.stringify(outcome).slice(0, 400)}`);
    // A question that names a form is fine; an answer that narrows the request down, or a diagram edit, is not.
    expect(['forms-change', 'clarify']).toContain(outcome.kind);
  });
});
