import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_READINESS, useAppStore } from '@/store/useAppStore';
import type { EngineIssue } from '@/lib/engineLint/engineLint';
import type { RichGraph } from '@/lib/richGraphSchema';
import { EngineIssues } from './EngineIssues';
import { showEngineIssue } from './showEngineIssue';

const modeler = { get: vi.fn() };
vi.mock('./BpmnModelerContext', () => ({ useBpmnModeler: () => ({ getModeler: () => modeler }) }));
vi.mock('./showEngineIssue', () => ({ showEngineIssue: vi.fn(() => true) }));

const graph = (target?: 'c7' | 'c8') =>
  ({
    version: 1,
    description: 'Order',
    meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: '', editHistory: [] },
    process: { id: 'P', name: 'Order', kind: 'process' },
    elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'Start' }],
    flows: [],
    ...(target ? { target } : {}),
  }) as RichGraph;

const issue = (n: number, severity: EngineIssue['severity'] = 'error'): EngineIssue => ({
  elementId: `E${n}`,
  entryIds: [`entry${n}`],
  code: 'c7.calledElementRequired',
  severity,
  rule: 'c7/calledElementRequired',
  message: `raw ${n}`,
  params: { element: `Step ${n}` },
});

beforeEach(() => {
  useAppStore.setState({ locale: 'en', richGraph: graph('c7'), engineReadiness: { placeholders: null, issues: [issue(1), issue(2, 'warn')] } });
});
afterEach(() => {
  cleanup();
  useAppStore.setState({ richGraph: null, engineReadiness: NO_READINESS });
  vi.mocked(showEngineIssue).mockClear();
});

describe('EngineIssues', () => {
  it('lists each check with its severity, in the language of the screen', () => {
    render(<EngineIssues />);
    const rows = screen.getAllByTestId('engine-issue');
    expect(rows).toHaveLength(2);
    expect(rows[0].getAttribute('data-severity')).toBe('error');
    expect(rows[1].getAttribute('data-severity')).toBe('warn');
    expect(rows[0].textContent).toContain('"Step 1" does not say which process it calls.');
    expect(screen.getByTestId('engine-issues').textContent).toContain('Engine checks (2)');
    expect(screen.getByTestId('engine-issues').textContent).toContain('never stop an export');
  });

  it('shows five and counts the rest', () => {
    useAppStore.setState({ engineReadiness: { placeholders: null, issues: [1, 2, 3, 4, 5, 6, 7].map((n) => issue(n)) } });
    render(<EngineIssues />);
    expect(screen.getAllByTestId('engine-issue')).toHaveLength(5);
    expect(screen.getByText('+2 more')).toBeTruthy();
  });

  it('Show goes to the step and its field', () => {
    render(<EngineIssues />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Show' })[1]);
    expect(showEngineIssue).toHaveBeenCalledWith(modeler, expect.objectContaining({ elementId: 'E2' }));
  });

  it('leaves out advice, and renders nothing without checks, without a diagram or on plain BPMN', () => {
    useAppStore.setState({ engineReadiness: { placeholders: null, issues: [issue(1, 'info')] } });
    const { container, rerender } = render(<EngineIssues />);
    expect(container.textContent).toBe('');
    useAppStore.setState({ engineReadiness: { placeholders: null, issues: [issue(1)] }, richGraph: graph() });
    rerender(<EngineIssues />);
    expect(container.textContent).toBe('');
    useAppStore.setState({ richGraph: null });
    rerender(<EngineIssues />);
    expect(container.textContent).toBe('');
  });
});
