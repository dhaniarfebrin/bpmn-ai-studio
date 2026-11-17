import { beforeEach, describe, expect, it, vi } from 'vitest';

const collectStream = vi.hoisted(() => vi.fn());
vi.mock('../../llmTransport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../llmTransport')>()),
  collectStream,
}));
const recordDiagnostic = vi.hoisted(() => vi.fn());
vi.mock('../../diagnostics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../diagnostics')>()),
  recordDiagnostic,
}));

import { useAppStore } from '@/store/useAppStore';
import { digestHash } from '../digest';
import { richLeaveInput } from '../fixtures';
import { REQDOC_SYSTEM_PROMPT } from './reqdocSkill';
import { generateNarrative } from './reqdocTransport';

const reply = (value: unknown, finishReason = 'stop') => ({
  text: typeof value === 'string' ? value : JSON.stringify(value),
  finishReason,
});

const GOOD = {
  sections: [
    {
      id: 'summary',
      items: [
        {
          text: 'Employees ask for leave and a manager decides.',
          refs: ['process_leave'],
          confirm: false,
        },
      ],
    },
    {
      id: 'goals',
      items: [
        { text: 'Give every request a recorded decision.', refs: ['process_leave'], confirm: true },
      ],
    },
  ],
};

type Call = [
  { role: string; content: string }[],
  string,
  string | undefined,
  Record<string, unknown>,
];
const callAt = (n: number) => collectStream.mock.calls[n] as unknown as Call;
const codes = (res: { diagnostics: { code: string }[] }) => res.diagnostics.map((d) => d.code);

beforeEach(() => {
  collectStream.mockReset();
  recordDiagnostic.mockReset();
  useAppStore.setState({ provider: 'deepseek', apiKey: 'k', isConfigured: true });
});

describe('generateNarrative', () => {
  it('makes one JSON-mode call with the static system prompt and the payload as the user message', async () => {
    collectStream.mockResolvedValueOnce(reply(GOOD));
    const input = richLeaveInput();
    const res = await generateNarrative(input, { template: 'prd', lang: 'id' });

    expect(collectStream).toHaveBeenCalledTimes(1);
    const [messages, system, , opts] = callAt(0);
    expect(system).toBe(REQDOC_SYSTEM_PROMPT);
    expect(opts.json).toBe(true);
    expect(messages).toHaveLength(1);
    expect(messages[0].role).toBe('user');
    expect(messages[0].content).toContain('[DOCUMENT] type: PRD');
    expect(messages[0].content).toContain('language: Indonesian');

    expect(res.sections.map((s) => s.id)).toEqual(['summary', 'goals']);
    expect(res.sections[0].items[0]).toMatchObject({ origin: 'ai', status: 'ok' });
    expect(res.sections[1].items[0].status).toBe('confirm');
    expect(res.failed).toEqual(['scope', 'metrics', 'assumptions']);
    expect(res.digest).toBe(digestHash(input));
    expect(res.model).toContain('deepseek');
  });

  it('gives the same system prompt for both templates and languages (prompt cache)', async () => {
    collectStream.mockResolvedValue(reply(GOOD));
    await generateNarrative(richLeaveInput(), { template: 'prd', lang: 'en' });
    await generateNarrative(richLeaveInput(), { template: 'srs', lang: 'id' });
    expect(callAt(0)[1]).toBe(callAt(1)[1]);
  });

  it('regenerates one section: only that id is asked for, and others in the reply are dropped', async () => {
    collectStream.mockResolvedValueOnce(reply(GOOD));
    const res = await generateNarrative(richLeaveInput(), {
      template: 'prd',
      lang: 'en',
      sections: ['goals'],
    });
    expect(callAt(0)[0][0].content).toContain('write: goals');
    expect(res.sections.map((s) => s.id)).toEqual(['goals']);
    expect(res.failed).toEqual([]);
    expect(codes(res)).toContain('reqdoc-section-dropped');
  });

  it('forces an invented number to [?] and a bad ref out', async () => {
    collectStream.mockResolvedValueOnce(
      reply({
        sections: [
          {
            id: 'summary',
            items: [
              { text: 'HR decides within 48 hours.', refs: ['t_hr', 'nope'], confirm: false },
              { text: 'Leave of more than 5 days needs HR.', refs: ['t_hr'], confirm: false },
            ],
          },
        ],
      })
    );
    const res = await generateNarrative(richLeaveInput(), {
      template: 'prd',
      lang: 'en',
      sections: ['summary'],
    });
    expect(res.sections[0].items[0]).toMatchObject({
      text: 'HR decides within [?] hours.',
      refs: ['t_hr'],
      status: 'confirm',
    });
    expect(res.sections[0].items[1]).toMatchObject({ status: 'ok' });
    expect(codes(res)).toContain('reqdoc-number-guarded');
    expect(codes(res)).toContain('reqdoc-ref-dropped');
  });

  describe('one schema retry', () => {
    it('retries once in plain text with the broken reply and the problem named', async () => {
      collectStream.mockResolvedValueOnce(reply('here are your sections'));
      collectStream.mockResolvedValueOnce(reply(GOOD));
      const res = await generateNarrative(richLeaveInput(), { template: 'prd', lang: 'en' });

      expect(collectStream).toHaveBeenCalledTimes(2);
      const [messages, system, , opts] = callAt(1);
      expect(system).toBe(REQDOC_SYSTEM_PROMPT);
      expect(opts.json).toBeUndefined();
      expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
      expect(messages[1].content).toBe('here are your sections');
      expect(messages[2].content).toContain('not valid JSON');
      expect(res.sections).toHaveLength(2);
      expect(codes(res)).toContain('reqdoc-schema-retry');
      expect(codes(res)).not.toContain('reqdoc-schema-failed');
      expect(recordDiagnostic).toHaveBeenCalledWith(
        'warn',
        'ReqDoc schema retry',
        expect.any(String)
      );
    });

    it('retries after a truncated reply with a shorter-output hint', async () => {
      collectStream.mockResolvedValueOnce(reply('{"sections":[{"id":"goals","items":[', 'length'));
      collectStream.mockResolvedValueOnce(reply(GOOD));
      const res = await generateNarrative(richLeaveInput(), { template: 'prd', lang: 'en' });
      expect(callAt(1)[0][2].content).toMatch(/cut off by the output limit/);
      expect(res.sections).toHaveLength(2);
    });

    it('retries when the reply is valid but nothing in it is usable', async () => {
      collectStream.mockResolvedValueOnce(
        reply({ sections: [{ id: 'functional', items: [{ text: 'x' }] }] })
      );
      collectStream.mockResolvedValueOnce(reply(GOOD));
      const res = await generateNarrative(richLeaveInput(), { template: 'prd', lang: 'en' });
      expect(collectStream).toHaveBeenCalledTimes(2);
      expect(res.sections).toHaveLength(2);
    });

    it('leaves every section empty after the second failure, and does not retry again', async () => {
      collectStream.mockResolvedValue(reply('{"sections": "nope"}'));
      const res = await generateNarrative(richLeaveInput(), { template: 'prd', lang: 'en' });
      expect(collectStream).toHaveBeenCalledTimes(2);
      expect(res.sections).toEqual([]);
      expect(res.failed).toEqual(['summary', 'goals', 'scope', 'metrics', 'assumptions']);
      expect(codes(res)).toEqual(['reqdoc-schema-retry', 'reqdoc-schema-failed']);
      expect(recordDiagnostic).toHaveBeenCalledWith(
        'warn',
        'ReqDoc narrative failed',
        expect.any(String)
      );
    });
  });

  describe('abort', () => {
    it('throws before any call when the signal is already aborted', async () => {
      const controller = new AbortController();
      controller.abort();
      await expect(
        generateNarrative(richLeaveInput(), {
          template: 'prd',
          lang: 'en',
          signal: controller.signal,
        })
      ).rejects.toThrow('Request aborted.');
      expect(collectStream).not.toHaveBeenCalled();
    });

    it('does not retry when the signal aborts during the first call', async () => {
      const controller = new AbortController();
      collectStream.mockImplementationOnce(async () => {
        controller.abort();
        return reply('garbage');
      });
      await expect(
        generateNarrative(richLeaveInput(), {
          template: 'prd',
          lang: 'en',
          signal: controller.signal,
        })
      ).rejects.toThrow('Request aborted.');
      expect(collectStream).toHaveBeenCalledTimes(1);
    });

    it('passes the signal to the transport', async () => {
      const controller = new AbortController();
      collectStream.mockResolvedValueOnce(reply(GOOD));
      await generateNarrative(richLeaveInput(), {
        template: 'prd',
        lang: 'en',
        signal: controller.signal,
      });
      expect(callAt(0)[3].signal).toBe(controller.signal);
    });
  });

  it('passes a provider error through, so the workspace can show it', async () => {
    collectStream.mockRejectedValueOnce(new Error('Provider down'));
    await expect(
      generateNarrative(richLeaveInput(), { template: 'prd', lang: 'en' })
    ).rejects.toThrow('Provider down');
  });

  it('reports progress as characters of the reply', async () => {
    collectStream.mockImplementationOnce(
      async (_m: unknown, _s: unknown, _model: unknown, opts: { onText: (t: string) => void }) => {
        opts.onText('abc');
        return reply(GOOD);
      }
    );
    const seen: number[] = [];
    await generateNarrative(richLeaveInput(), {
      template: 'prd',
      lang: 'en',
      onProgress: (n) => seen.push(n),
    });
    expect(seen).toEqual([3]);
  });

  it('makes no call when the template has none of the requested sections', async () => {
    const res = await generateNarrative(richLeaveInput(), {
      template: 'prd',
      lang: 'en',
      sections: ['nfr'],
    });
    expect(collectStream).not.toHaveBeenCalled();
    expect(res).toMatchObject({ sections: [], failed: [] });
  });

  it('sends one message id per request, shared by its schema retry', async () => {
    collectStream.mockResolvedValueOnce(reply('not json')).mockResolvedValueOnce(reply(GOOD));
    await generateNarrative(richLeaveInput(), { template: 'prd', lang: 'en' });
    await generateNarrative(richLeaveInput(), { template: 'prd', lang: 'en' }).catch(() => undefined);
    const id = (n: number) => callAt(n)[3].studioMessageId;
    expect(id(0)).toMatch(/^[0-9a-f-]{36}$/);
    expect(id(1)).toBe(id(0));
    expect(id(2)).not.toBe(id(0));
  });
});
