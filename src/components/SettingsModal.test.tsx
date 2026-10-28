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
  useAppStore.setState({ locale: 'en', isConfigured: false, richGraph: null });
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
