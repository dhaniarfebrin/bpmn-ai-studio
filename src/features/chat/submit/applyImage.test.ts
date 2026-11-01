import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RichGraph } from '@/lib/richGraphSchema';
import { setCurrentLocale, t } from '@/i18n';
import { kindLabel } from '@/lib/friendlyMessages';
import { clearDiagnostics, getDiagnostics } from '@/lib/diagnostics';
import { applyImage } from './applyImage';
import type { SubmitContext } from './types';
import type { ChatMessage } from '../types';

function generated(): RichGraph {
  return {
    version: 1,
    description: 'Order process',
    meta: {
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      originalPrompt: '',
      editHistory: [],
    },
    process: { id: 'process_1', name: 'Process', kind: 'process' },
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Start' },
      { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
    ],
    flows: [{ id: 'flow_1', from: 'start', to: 'end', kind: 'sequence' }],
  };
}

function setup() {
  const messages: ChatMessage[] = [];
  const ctx = {
    updateMessages: vi.fn((updater: (prev: ChatMessage[]) => ChatMessage[]) => {
      messages.splice(0, messages.length, ...updater(messages));
    }),
    notify: vi.fn(),
  } satisfies Pick<SubmitContext, 'updateMessages' | 'notify'>;
  const clearAttachment = vi.fn();
  return { ctx, messages, clearAttachment };
}

afterEach(() => setCurrentLocale('en'));

describe('applyImage', () => {
  it('adds the review line to the reply of a Camunda draft that holds code, and not to the model payload', async () => {
    const { ctx, messages, clearAttachment } = setup();
    const draft = generated();
    draft.target = 'c7';
    draft.elements.push({ id: 'script', type: 'bpmn:ScriptTask', name: 'Calc', script: 'x = 1' });

    await applyImage(ctx, { prompt: '', imageName: 'a.png', generated: draft }, vi.fn().mockResolvedValue(undefined), clearAttachment);

    expect(messages[0].display).toBe(`Order process\n${t('ops.executionReview', { what: `${kindLabel('bpmn:ScriptTask')} "Calc"` })}`);
    expect(messages[0].payload).toBe('Order process');
  });

  it('stores the English image tag in edit history under a non-English locale', async () => {
    setCurrentLocale('id');
    const { ctx, messages, clearAttachment } = setup();
    const replaceDiagram = vi.fn().mockResolvedValue(undefined);

    await applyImage(
      ctx,
      { prompt: 'Draw this', imageName: 'sketch.png', generated: generated() },
      replaceDiagram,
      clearAttachment,
    );

    const [graph, label] = replaceDiagram.mock.calls[0] as [RichGraph, string];
    expect(graph.meta.editHistory.map((e) => e.prompt)).toEqual(['Draw this [image: sketch.png]']);
    expect(label).toBe('Sebelum membuat dari sketch.png');
    expect(messages).toEqual([
      { role: 'assistant', display: 'Order process', payload: 'Order process' },
    ]);
  });

  it('stores the process pool next to black boxes, like any other model reply', async () => {
    const { ctx, clearAttachment } = setup();
    const replaceDiagram = vi.fn().mockResolvedValue(undefined);
    const drafted: RichGraph = {
      ...generated(),
      pools: [{ id: 'pool_client', name: 'Client', blackBox: true }],
      lanes: [{ id: 'lane_a', name: 'Team', order: 0 }],
    };

    await applyImage(
      ctx,
      { prompt: 'Draw this', imageName: 'sketch.png', generated: drafted },
      replaceDiagram,
      clearAttachment,
    );

    const [graph] = replaceDiagram.mock.calls[0] as [RichGraph, string];
    expect(graph.pools?.map((pool) => pool.id)).toEqual(['Pool_process_1', 'pool_client']);
    expect(graph.lanes?.map((lane) => lane.poolId)).toEqual(['Pool_process_1']);
  });

  it('trims the history prompt when the user typed no text', async () => {
    const { ctx, clearAttachment } = setup();
    const replaceDiagram = vi.fn().mockResolvedValue(undefined);

    await applyImage(
      ctx,
      { prompt: '', imageName: 'sketch.png', generated: generated() },
      replaceDiagram,
      clearAttachment,
    );

    const [graph] = replaceDiagram.mock.calls[0] as [RichGraph, string];
    expect(graph.meta.editHistory[0].prompt).toBe('[image: sketch.png]');
  });

  it('returns the localized render error and leaves attachment, chat and notice alone', async () => {
    setCurrentLocale('id');
    clearDiagnostics();
    const { ctx, clearAttachment } = setup();
    const replaceDiagram = vi.fn().mockRejectedValue(new Error('bad xml'));

    const outcome = await applyImage(
      ctx,
      { prompt: 'Draw this', imageName: 'sketch.png', generated: generated() },
      replaceDiagram,
      clearAttachment,
    );

    // The raw text may name internals: the banner is a plain sentence, the detail goes to the diagnostics.
    expect(outcome).toEqual({
      kind: 'failed',
      renderError: 'Diagram tidak bisa ditampilkan. Salin diagnostik untuk detailnya.',
    });
    expect(getDiagnostics().at(-1)).toMatchObject({ message: 'Render failed', detail: 'bad xml' });
    expect(clearAttachment).not.toHaveBeenCalled();
    expect(ctx.updateMessages).not.toHaveBeenCalled();
    expect(ctx.notify).not.toHaveBeenCalled();
  });

  it('clears the attachment, posts one assistant message and notifies once on success', async () => {
    const { ctx, messages, clearAttachment } = setup();
    const replaceDiagram = vi.fn().mockResolvedValue(undefined);

    const outcome = await applyImage(
      ctx,
      { prompt: 'Draw this', imageName: 'sketch.png', generated: generated() },
      replaceDiagram,
      clearAttachment,
    );

    expect(outcome).toEqual({ kind: 'applied' });
    expect(clearAttachment).toHaveBeenCalledOnce();
    expect(messages).toEqual([
      { role: 'assistant', display: 'Order process', payload: 'Order process' },
    ]);
    expect(ctx.notify).toHaveBeenCalledOnce();
    expect(ctx.notify).toHaveBeenCalledWith({
      kind: 'diagram-generated',
      title: 'BPMN diagram generated',
      detail: 'Order process',
    });
  });
});
