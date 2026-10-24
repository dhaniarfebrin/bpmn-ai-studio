import { describe, expect, it, vi } from 'vitest';
import { autoLayoutXml } from './autoLayout';
import fixture from './fixtures/twoPool.bpmn?raw';

describe('autoLayoutXml', () => {
  it('lays out inline when a Worker is unavailable', async () => {
    vi.stubGlobal('Worker', undefined);
    const result = await autoLayoutXml(fixture);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.xml).toContain('<bpmndi:BPMNPlane');
      expect(result.xml).toContain('Participant_1');
    }
  });
});
