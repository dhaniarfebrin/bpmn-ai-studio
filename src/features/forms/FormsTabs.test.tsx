import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n';

const selection = vi.hoisted(() => ({ current: null as { id: string; type: string } | null }));
vi.mock('./useCanvasSelection', () => ({ useCanvasSelection: () => selection.current }));

import { FormsTabs } from './FormsTabs';
import { useFormsStore } from './formsStore';
import { useVisibleTab } from './useVisibleTab';

beforeEach(() => {
  useAppStore.setState({ locale: 'en' });
  useFormsStore.setState({ tab: 'properties' });
  selection.current = null;
});
afterEach(cleanup);

const tabs = () => screen.getAllByRole('tab').map((tab) => tab.textContent);

describe('the tabs of the Properties card', () => {
  it('shows Properties and Form, and the Decision tab only for a Business Rule Task', () => {
    const view = render(<FormsTabs />);
    expect(tabs()).toEqual([t('forms.tab.properties'), t('forms.tab.form')]);
    selection.current = { id: 'U', type: 'bpmn:UserTask' };
    view.rerender(<FormsTabs />);
    expect(tabs()).toEqual([t('forms.tab.properties'), t('forms.tab.form')]);
    selection.current = { id: 'B', type: 'bpmn:BusinessRuleTask' };
    view.rerender(<FormsTabs />);
    expect(tabs()).toEqual([t('forms.tab.properties'), t('forms.tab.form'), t('dmn.tab.decision')]);
  });

  it('selects the Decision tab on a click, like the others', () => {
    selection.current = { id: 'B', type: 'bpmn:BusinessRuleTask' };
    render(<FormsTabs />);
    fireEvent.click(screen.getByTestId('forms-tab-decision'));
    expect(useFormsStore.getState().tab).toBe('decision');
    expect(screen.getByTestId('forms-tab-decision').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('forms-tab-properties').getAttribute('aria-selected')).toBe('false');
  });

  it('falls back to Properties when another item is selected, and returns with the next task', () => {
    useFormsStore.setState({ tab: 'decision' });
    selection.current = { id: 'B', type: 'bpmn:BusinessRuleTask' };
    const { result, rerender } = renderHook(() => useVisibleTab());
    expect(result.current).toEqual({ tab: 'decision', hasDecisionTab: true });
    selection.current = { id: 'S', type: 'bpmn:StartEvent' };
    rerender();
    expect(result.current).toEqual({ tab: 'properties', hasDecisionTab: false });
    expect(useFormsStore.getState().tab).toBe('decision');
    selection.current = { id: 'B2', type: 'bpmn:BusinessRuleTask' };
    act(() => rerender());
    expect(result.current.tab).toBe('decision');
  });
});
