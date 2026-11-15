import { describe, expect, it } from 'vitest';

import { buildFeedbackSummary, type FeedbackInput } from './feedbackSummary';
import type { RichGraph } from './richGraphSchema';

const graph: RichGraph = {
  version: 1,
  description: 'Leave',
  meta: { createdAt: '2026-01-01', updatedAt: '2026-01-01', originalPrompt: 'secret prompt', editHistory: [] },
  process: { id: 'P', name: 'Leave request', kind: 'process' },
  elements: [{ id: 'T', type: 'bpmn:Task', name: 'Approve salary raise' }],
  flows: [],
};

const base: FeedbackInput = {
  message: 'The diagram was empty',
  includeDiagram: false,
  graph,
  diagnostics: [
    { at: '2026-01-01T00:00:00Z', level: 'error', message: 'render failed', detail: 'key sk-abcdef1234567890 rejected' },
  ],
  locale: 'id',
  provider: 'deepseek',
  userAgent: 'TestBrowser/1.0',
  appVersion: '1.2.3 (abc1234)',
};

describe('buildFeedbackSummary', () => {
  it('redacts provider keys that slipped into diagnostics', () => {
    const text = buildFeedbackSummary(base);
    expect(text).not.toContain('sk-abcdef1234567890');
    expect(text).toContain('sk-…');
  });

  it('leaves diagram content out unless asked', () => {
    const text = buildFeedbackSummary(base);
    expect(text).toContain('The diagram was empty');
    expect(text).toContain('provider: deepseek');
    expect(text).not.toContain('Approve salary raise');
  });

  it('puts the build version in the environment block', () => {
    expect(buildFeedbackSummary(base)).toContain('version: 1.2.3 (abc1234)');
  });

  it('includes the stripped diagram when asked', () => {
    const text = buildFeedbackSummary({ ...base, includeDiagram: true });
    expect(text).toContain('Approve salary raise');
    expect(text).not.toContain('secret prompt');
  });

  it('trims long details and keeps only the last ten diagnostics', () => {
    const diagnostics = Array.from({ length: 12 }, (_, i) => ({
      at: `t${i}`,
      level: 'warn' as const,
      message: `m${i}`,
      detail: 'x'.repeat(500),
    }));
    const text = buildFeedbackSummary({ ...base, diagnostics });
    expect(text).not.toContain('t1 warn');
    expect(text).toContain('t11 warn m11');
    expect(text).not.toContain('x'.repeat(121));
  });
});
