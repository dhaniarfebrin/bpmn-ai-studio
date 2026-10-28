import { describe, expect, it, vi } from 'vitest';
import type { RichGraph } from '@/lib/richGraphSchema';
import { readXml, renderToModeler } from '@/features/bpmn/canvasSync';
import { checkAppliedState } from '@/lib/stateInvariant';
import { recordDiagnostic } from '@/lib/diagnostics';
import { healIfDiverged } from './healIfDiverged';
import type { AppliedCanvas } from './types';

vi.mock('@/features/bpmn/canvasSync', () => ({ readXml: vi.fn(), renderToModeler: vi.fn() }));
vi.mock('@/lib/stateInvariant', () => ({ checkAppliedState: vi.fn() }));
vi.mock('@/lib/diagnostics', () => ({ recordDiagnostic: vi.fn() }));

const stored = { description: 'stored' } as RichGraph;
const other = { description: 'applied' } as RichGraph;

function canvas(): AppliedCanvas {
  return {
    graph: () => other,
    xml: () => '<old/>',
    commitApplied: vi.fn(),
    commitGraph: vi.fn(),
    commitXml: vi.fn(),
  };
}

describe('healIfDiverged', () => {
  it('does nothing when the state agrees', async () => {
    vi.mocked(readXml).mockResolvedValue('<live/>');
    vi.mocked(checkAppliedState).mockResolvedValue([]);
    const applied = canvas();

    expect(await healIfDiverged({}, stored, applied, 'apply')).toBe(false);
    expect(checkAppliedState).toHaveBeenCalledWith({ liveXml: '<live/>', stored, applied: other });
    expect(renderToModeler).not.toHaveBeenCalled();
    expect(recordDiagnostic).not.toHaveBeenCalled();
  });

  it('logs, re-renders from the stored graph and commits it', async () => {
    vi.mocked(readXml).mockResolvedValue('<live/>');
    vi.mocked(checkAppliedState).mockResolvedValue(['canvas: pool "Client" missing']);
    const applied = canvas();
    const modeler = {};

    expect(await healIfDiverged(modeler, stored, applied, 'restore')).toBe(true);
    expect(recordDiagnostic).toHaveBeenCalledWith(
      'warn',
      'State divergence',
      'restore: canvas: pool "Client" missing',
    );
    expect(renderToModeler).toHaveBeenCalledWith(modeler, stored);
    expect(applied.commitApplied).toHaveBeenCalledWith(stored, '<live/>');
  });

  it('never re-renders over a canvas that may hold a manual draft', async () => {
    vi.mocked(checkAppliedState).mockResolvedValue(['stored vs applied: update-element task']);
    const applied = canvas();

    expect(await healIfDiverged({}, stored, applied, 'boot', { checkCanvas: false })).toBe(true);
    expect(readXml).not.toHaveBeenCalled();
    expect(checkAppliedState).toHaveBeenCalledWith({ liveXml: null, stored, applied: other });
    expect(renderToModeler).not.toHaveBeenCalled();
    expect(applied.commitGraph).toHaveBeenCalledWith(stored);
  });
});
