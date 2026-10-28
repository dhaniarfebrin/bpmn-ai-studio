import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/features/bpmn/BpmnModelerContext', () => ({
  useBpmnModeler: () => ({ importBpmnFile: vi.fn() }),
}));

import { getTemplate } from '@/features/chat/templates';
import { t } from '@/i18n';
import { useAppStore } from '@/store/useAppStore';
import { SettingsModal } from './SettingsModal';

const templateButton = () => screen.queryByRole('button', { name: t('settings.startFromTemplate') });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  useAppStore.setState({ locale: 'en', isConfigured: false, richGraph: null, rememberKey: true, apiKey: '' });
});
afterEach(() => {
  cleanup();
  useAppStore.setState({ richGraph: null });
});

describe('SettingsModal "Use a template"', () => {
  it('shows next to "Explore sample" without a key and without a diagram', () => {
    render(<SettingsModal open onOpenChange={() => {}} onExploreSample={() => {}} />);
    expect(screen.getByRole('button', { name: t('settings.exploreSample') })).toBeDefined();
    expect(templateButton()).not.toBeNull();
  });

  it('suppresses the setup dialog and closes it, like "Explore sample" does', () => {
    const onOpenChange = vi.fn();
    const onExploreSample = vi.fn();
    render(<SettingsModal open onOpenChange={onOpenChange} onExploreSample={onExploreSample} />);
    fireEvent.click(templateButton() as HTMLElement);
    expect(onExploreSample).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('is hidden when a diagram exists, because the empty canvas is not showing', () => {
    useAppStore.setState({ richGraph: getTemplate('leave-request', 'en') });
    render(<SettingsModal open onOpenChange={() => {}} onExploreSample={() => {}} />);
    expect(screen.getByRole('button', { name: t('settings.exploreSample') })).toBeDefined();
    expect(templateButton()).toBeNull();
  });

  it('is hidden once a key is configured', () => {
    useAppStore.setState({ isConfigured: true });
    render(<SettingsModal open onOpenChange={() => {}} onExploreSample={() => {}} />);
    expect(templateButton()).toBeNull();
  });
});

describe('SettingsModal "Remember key on this browser"', () => {
  const checkbox = () => screen.getByRole('checkbox', { name: t('settings.rememberKey') }) as HTMLInputElement;

  it('is checked by default and explains the shared-computer case', () => {
    render(<SettingsModal open onOpenChange={() => {}} />);
    expect(checkbox().checked).toBe(true);
    expect(screen.getByText(t('settings.rememberKeyHelp'))).toBeDefined();
  });

  it('applies immediately: unchecking moves the stored key to sessionStorage', () => {
    useAppStore.getState().setApiKey('sk-secret');
    render(<SettingsModal open onOpenChange={() => {}} />);
    fireEvent.click(checkbox());
    expect(useAppStore.getState().rememberKey).toBe(false);
    expect(checkbox().checked).toBe(false);
    expect(localStorage.getItem('bpmn-ai-storage')).not.toContain('sk-secret');
    expect(sessionStorage.getItem('bpmn-ai-session-key')).toBe('sk-secret');
  });

  it('"Clear stored key" empties both storages', () => {
    useAppStore.getState().setRememberKey(false);
    useAppStore.getState().setApiKey('sk-secret');
    render(<SettingsModal open onOpenChange={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: t('settings.clearKey') }));
    expect(useAppStore.getState().apiKey).toBe('');
    expect(sessionStorage.getItem('bpmn-ai-session-key')).toBeNull();
    expect(localStorage.getItem('bpmn-ai-storage')).not.toContain('sk-secret');
  });
});
