import { beforeEach, describe, expect, it, vi } from 'vitest';

const collectStream = vi.hoisted(() => vi.fn());
vi.mock('../llmTransport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../llmTransport')>()),
  collectStream,
}));
vi.mock('../diagnostics', () => ({ recordDiagnostic: vi.fn() }));

import { narrateScenario } from './narrationTransport';
import type { Scenario } from './types';

const scenario = { id: 's1', scenes: [] } as unknown as Scenario;
const idOf = (n: number) => (collectStream.mock.calls[n] as unknown[][])[3] as { studioMessageId?: string };

beforeEach(() => collectStream.mockReset());

describe('narrateScenario message id', () => {
  it('shares one id between a line and its retry, and uses a new id per line', async () => {
    collectStream.mockResolvedValue({ text: 'not json', finishReason: 'stop' });
    await narrateScenario(scenario, { lang: 'en' } as never);
    await narrateScenario(scenario, { lang: 'en' } as never);
    expect(collectStream).toHaveBeenCalledTimes(4);
    expect(idOf(0).studioMessageId).toMatch(/^[0-9a-f-]{36}$/);
    expect(idOf(1).studioMessageId).toBe(idOf(0).studioMessageId);
    expect(idOf(2).studioMessageId).toBe(idOf(3).studioMessageId);
    expect(idOf(2).studioMessageId).not.toBe(idOf(0).studioMessageId);
  });
});
