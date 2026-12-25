// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildDmnXml } from './dmnFromOps';
import { ops } from './testUtils';

const ROUTE = ops({
  op: 'addDecision',
  key: 'route',
  name: 'Approval route',
  table: {
    hitPolicy: 'FIRST',
    inputs: [{ label: 'Amount', expr: 'amount', type: 'number' }],
    outputs: [{ label: 'Route', name: 'route', type: 'string' }],
    rules: [
      { when: ['< 1000'], then: ['"Manager"'] },
      { when: ['-'], then: ['"Director"'] },
    ],
  },
});

describe('buildDmnXml', () => {
  it('builds a decision table document', async () => {
    const xml = await buildDmnXml(ROUTE, 'none', 'Routes');
    expect(xml).toContain('name="Approval route"');
    expect(xml).toContain('hitPolicy="FIRST"');
    expect(xml).toContain('Director');
  });

  it('writes the engine platform for a Camunda target', async () => {
    const xml = await buildDmnXml(ROUTE, 'c7', 'Routes');
    expect(xml).toContain('modeler:executionPlatform');
    expect(xml).toContain('camunda:historyTimeToLive');
  });

  it('throws when an op cannot be applied', async () => {
    const bad = ops({ op: 'removeDecision', id: 'nope' });
    await expect(buildDmnXml(bad, 'none', 'x')).rejects.toThrow();
  });
});
