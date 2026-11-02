import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GraphPatcher } from '@/features/bpmn/BpmnModelerContext';
import { linkDecision, readLink } from '@/lib/dmn/decisionLink';
import { loadDmn, saveDmn } from '@/lib/dmn/dmnStorage';
import { resetPageState } from '@/lib/workspace';
import type { RichGraph } from '@/lib/richGraphSchema';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n';

const selection = vi.hoisted(() => ({ current: null as { id: string; type: string } | null }));
const patchGraph = vi.hoisted(() => vi.fn());
vi.mock('@/features/forms/useCanvasSelection', () => ({ useCanvasSelection: () => selection.current }));
vi.mock('@/features/bpmn/BpmnModelerContext', () => ({ useBpmnModeler: () => ({ patchGraph }) }));

import { DecisionTab } from './DecisionTab';
import { useDmnStore } from './dmnStore';

const XML = readFileSync(path.resolve(__dirname, '../../lib/fixtures/dmn/full.dmn'), 'utf8');

const graph = (target?: 'c7' | 'c8'): RichGraph => ({
  version: 1,
  description: 'd',
  meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: '', editHistory: [] },
  process: { id: 'P', name: 'Order', kind: 'process' },
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'Start' },
    { id: 'B', type: 'bpmn:BusinessRuleTask', name: 'Check risk' },
    { id: 'E', type: 'bpmn:EndEvent', name: 'End' },
  ],
  flows: [
    { id: 'f1', from: 'S', to: 'B', kind: 'sequence' },
    { id: 'f2', from: 'B', to: 'E', kind: 'sequence' },
  ],
  ...(target ? { target } : {}),
});

/** The patch action as the chat registers it, minus the canvas: the patch runs on the stored graph. */
const applyPatch: GraphPatcher = async (patch) => {
  const before = useAppStore.getState().richGraph!;
  const next = patch(before);
  if (next !== before) useAppStore.setState({ richGraph: next });
  return { ok: true, changed: next !== before };
};

const mount = (g: RichGraph | null = graph(), xml: string | null = XML) => {
  if (xml) saveDmn(xml, g?.target ?? 'none');
  useDmnStore.getState().reload();
  useAppStore.setState({ richGraph: g });
  selection.current = { id: 'B', type: 'bpmn:BusinessRuleTask' };
  return render(<DecisionTab />);
};
const stored = () => useAppStore.getState().richGraph!.elements.find((e) => e.id === 'B')!;
const select = (value: string) => fireEvent.change(screen.getByTestId('decision-select'), { target: { value } });

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  patchGraph.mockReset().mockImplementation(applyPatch);
  useAppStore.setState({ locale: 'en', richGraph: null, assistantBusy: false });
  useDmnStore.setState(useDmnStore.getInitialState());
});
afterEach(cleanup);

describe('the Decision tab', () => {
  it('offers the stored decisions and links the task to the one picked', async () => {
    mount();
    const options = [...screen.getByTestId('decision-select').querySelectorAll('option')].map((o) => o.textContent);
    expect(options).toEqual([t('dmn.tab.choose'), 'Risk', 'Label']);
    select('Decision_risk');
    await waitFor(() => expect(patchGraph).toHaveBeenCalledTimes(1));
    expect(patchGraph.mock.calls[0][1]).toContain('Check risk');
    expect(readLink(stored(), 'none')).toEqual({ decisionId: 'Decision_risk' });
    // Plain DMN has no result settings to show.
    await waitFor(() => expect(screen.getByText(t('dmn.tab.noEngine'))).toBeTruthy());
    expect(screen.queryByTestId('decision-result')).toBeNull();
  });

  it('on Camunda 7 fills the result variable and the mapping from the decision, and lets both be changed', async () => {
    mount(graph('c7'));
    select('Decision_risk');
    await waitFor(() => expect(screen.getByTestId('decision-result')).toBeTruthy());
    const link = readLink(stored(), 'c7')!;
    expect(link).toMatchObject({ decisionId: 'Decision_risk', mapping: 'singleEntry' });
    expect((screen.getByTestId('decision-result') as HTMLInputElement).value).toBe(link.resultVariable);

    const result = screen.getByTestId('decision-result');
    fireEvent.change(result, { target: { value: 'riskLevel' } });
    fireEvent.blur(result);
    await waitFor(() => expect(readLink(stored(), 'c7')?.resultVariable).toBe('riskLevel'));

    fireEvent.change(screen.getByTestId('decision-mapping'), { target: { value: 'resultList' } });
    await waitFor(() => expect(readLink(stored(), 'c7')?.mapping).toBe('resultList'));
    expect(readLink(stored(), 'c7')?.resultVariable).toBe('riskLevel');
  });

  it('on Camunda 8 shows the result variable and no mapping', async () => {
    mount(graph('c8'));
    select('Decision_label');
    await waitFor(() => expect(screen.getByTestId('decision-result')).toBeTruthy());
    expect(screen.queryByTestId('decision-mapping')).toBeNull();
    expect(readLink(stored(), 'c8')?.decisionId).toBe('Decision_label');
  });

  it('names the result variable after the decision when it has several outputs, and says what the variable holds', async () => {
    const multi = `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/" id="D" name="M" namespace="http://example.org/dmn">
  <decision id="Decision_offer" name="Credit offer">
    <decisionTable id="T" hitPolicy="UNIQUE">
      <input id="I1"><inputExpression id="IE1" typeRef="number"><text>amount</text></inputExpression></input>
      <output id="O1" name="tier" typeRef="string" />
      <output id="O2" name="limit" typeRef="number" />
      <rule id="R1"><inputEntry id="R1i"><text>&gt; 1</text></inputEntry><outputEntry id="R1a"><text>"a"</text></outputEntry><outputEntry id="R1b"><text>1</text></outputEntry></rule>
    </decisionTable>
  </decision>
</definitions>`;
    mount(graph('c8'), multi);
    select('Decision_offer');
    const result = (await screen.findByTestId('decision-result')) as HTMLInputElement;
    await waitFor(() => expect(result.value).toBe('creditOffer'));
    expect(readLink(stored(), 'c8')?.resultVariable).toBe('creditOffer');
    expect(screen.getByTestId('decision-result-multi').textContent).toBe(t('dmn.tab.result.multi', { outputs: 'tier, limit' }));
  });

  it('shows no multi-output hint for a single-output decision', async () => {
    mount(graph('c8'));
    select('Decision_risk');
    await screen.findByTestId('decision-result');
    expect(screen.queryByTestId('decision-result-multi')).toBeNull();
  });

  it('puts back the stored name when the result variable is not a name', async () => {
    mount(graph('c8'));
    select('Decision_risk');
    const result = (await screen.findByTestId('decision-result')) as HTMLInputElement;
    const before = result.value;
    patchGraph.mockClear();
    fireEvent.change(result, { target: { value: 'not a name' } });
    fireEvent.blur(result);
    expect(patchGraph).not.toHaveBeenCalled();
    expect(result.value).toBe(before);
  });

  it('removes the link when "No decision" is picked', async () => {
    const linked = linkDecision(graph(), 'B', { decisionId: 'Decision_risk' });
    if (!linked.ok) throw new Error('link failed');
    mount(linked.graph);
    expect((screen.getByTestId('decision-select') as HTMLSelectElement).value).toBe('Decision_risk');
    select('');
    await waitFor(() => expect(readLink(stored(), 'none')).toBeUndefined());
  });

  it('opens the decision in the Decisions workspace', () => {
    const linked = linkDecision(graph(), 'B', { decisionId: 'Decision_risk' });
    if (!linked.ok) throw new Error('link failed');
    mount(linked.graph);
    fireEvent.click(screen.getByTestId('decision-open'));
    expect(useDmnStore.getState()).toMatchObject({ workspaceOpen: true, focusId: 'Decision_risk' });
  });

  it('warns about a link to a decision that is not there, and still lists it', () => {
    const linked = linkDecision(graph(), 'B', { decisionId: 'gone' });
    if (!linked.ok) throw new Error('link failed');
    mount(linked.graph);
    expect(screen.getByTestId('decision-dangling').textContent).toContain('gone');
    expect((screen.getByTestId('decision-select') as HTMLSelectElement).value).toBe('gone');
    expect(screen.queryByTestId('decision-open')).toBeNull();
  });

  it('asks before it replaces code the task runs on its own', async () => {
    const own: RichGraph = {
      ...graph('c7'),
      elements: graph('c7').elements.map((e) => (e.id === 'B' ? { ...e, ext: { props: { 'camunda:class': 'com.acme.Rules' } } } : e)),
    };
    mount(own);
    select('Decision_risk');
    const banner = await screen.findByTestId('decision-replace');
    expect(banner.textContent).toContain(t('dmn.tab.replace.body'));
    expect(patchGraph).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('decision-replace-confirm'));
    await waitFor(() => expect(patchGraph).toHaveBeenCalledTimes(1));
    expect(readLink(stored(), 'c7')?.decisionId).toBe('Decision_risk');
    expect(JSON.stringify(stored().ext)).not.toContain('com.acme.Rules');
  });

  it('says so when the assistant is busy and nothing changed', async () => {
    patchGraph.mockResolvedValue({ ok: false, reason: 'busy' });
    mount();
    select('Decision_risk');
    expect((await screen.findByRole('alert')).textContent).toContain(t('dmn.tab.busy'));
  });

  it('starts a decision table for the task, links it and opens it', async () => {
    mount(graph(), null);
    expect(screen.getByTestId('decision-empty')).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByTestId('decision-new')));
    await waitFor(() => expect(useDmnStore.getState().workspaceOpen).toBe(true));
    const id = useDmnStore.getState().focusId!;
    expect(loadDmn()?.xml).toContain(`id="${id}"`);
    expect(loadDmn()?.xml).toContain('name="Check risk"');
    expect(readLink(stored(), 'none')?.decisionId).toBe(id);
  });

  it('disables the controls while the assistant is busy', () => {
    mount();
    act(() => useAppStore.setState({ assistantBusy: true }));
    expect((screen.getByTestId('decision-select') as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByTestId('decision-new') as HTMLButtonElement).disabled).toBe(true);
  });

  it('explains when there is no diagram, and when the task is not saved yet', () => {
    mount(null);
    expect(screen.getByText(t('dmn.tab.noGraph'))).toBeTruthy();
    cleanup();
    useAppStore.setState({ richGraph: graph() });
    selection.current = { id: 'missing', type: 'bpmn:BusinessRuleTask' };
    render(<DecisionTab />);
    expect(screen.getByText(t('dmn.tab.notSynced'))).toBeTruthy();
  });
});
