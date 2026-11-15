import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const importBpmnFile = vi.fn();
vi.mock('@/features/bpmn/BpmnModelerContext', () => ({
  useBpmnModeler: () => ({ importBpmnFile }),
}));

import { t } from '@/i18n';
import { useAppStore } from '@/store/useAppStore';
import { clearDiagnostics } from '@/lib/diagnostics';
import { ConnectAiDialog } from './ConnectAiDialog';

const keyInput = () => screen.getByLabelText(t('settings.apiKeyLabel')) as HTMLInputElement;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  importBpmnFile.mockReset();
  useAppStore.setState({ locale: 'en', provider: 'deepseek', isConfigured: false, rememberKey: true, apiKey: '' });
});
afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
  useAppStore.setState({ locale: 'en' });
  clearDiagnostics();
});

describe('ConnectAiDialog', () => {
  it('is the short form: key, how-to, provider row and remember key; no language, test or clear', () => {
    render(<ConnectAiDialog open onOpenChange={() => {}} />);
    expect(screen.getByRole('dialog').textContent).toContain(t('connect.title'));
    expect(keyInput()).toBeDefined();
    expect(document.activeElement).toBe(keyInput());
    expect(screen.getByText(t('connect.provider', { provider: 'DeepSeek' }), { exact: false })).toBeDefined();
    expect(screen.getByRole('checkbox', { name: t('settings.rememberKey') })).toBeDefined();
    expect(screen.queryByLabelText(t('settings.language'))).toBeNull();
    expect(screen.queryByLabelText(t('settings.provider'))).toBeNull();
    expect(screen.queryByRole('button', { name: t('settings.testConnection') })).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getByRole('button', { name: t('settings.exploreSample') })).toBeDefined();
  });

  it('lists the steps to get a key as a numbered list', () => {
    render(<ConnectAiDialog open onOpenChange={() => {}} />);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toHaveLength(3);
  });

  it('"Change" reveals the provider select', () => {
    render(<ConnectAiDialog open onOpenChange={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: t('connect.change') }));
    expect(screen.getByLabelText(t('settings.provider'))).toBeDefined();
  });

  it('opens the provider fields and the Base URL by itself for a stored router', () => {
    useAppStore.setState({ provider: 'router' });
    render(<ConnectAiDialog open onOpenChange={() => {}} />);
    expect(screen.getByLabelText(t('settings.provider'))).toBeDefined();
    expect(screen.getByLabelText(t('settings.baseUrl'))).toBeDefined();
  });

  it('saves on Enter and closes when the model list answers', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ data: [{ id: 'deepseek-flash' }] })));
    const onOpenChange = vi.fn();
    render(<ConnectAiDialog open onOpenChange={onOpenChange} />);
    fireEvent.change(keyInput(), { target: { value: 'sk-test' } });
    fireEvent.keyDown(keyInput(), { key: 'Enter' });
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(useAppStore.getState().apiKey).toBe('sk-test');
    expect(useAppStore.getState().isConfigured).toBe(true);
  });

  it('does not save a rejected key', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 401 })));
    const onOpenChange = vi.fn();
    render(<ConnectAiDialog open onOpenChange={onOpenChange} />);
    fireEvent.change(keyInput(), { target: { value: 'sk-test' } });
    fireEvent.click(screen.getByRole('button', { name: t('connect.submit') }));
    await screen.findByText(t('settings.keyNotSaved'));
    expect(screen.getByText(t('errors.keyRejected', { provider: 'DeepSeek' }))).toBeDefined();
    expect(useAppStore.getState().apiKey).toBe('');
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('still saves on a 5xx, says it was not verified and keeps the dialog open', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 503 })));
    const onOpenChange = vi.fn();
    render(<ConnectAiDialog open onOpenChange={onOpenChange} />);
    fireEvent.change(keyInput(), { target: { value: 'sk-test' } });
    fireEvent.click(screen.getByRole('button', { name: t('connect.submit') }));
    await screen.findByText(t('settings.keyUnverified', { provider: 'DeepSeek' }));
    expect(useAppStore.getState().apiKey).toBe('sk-test');
    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('opens the provider fields when a non-default provider fails', async () => {
    useAppStore.setState({ provider: 'openai' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 401 })));
    render(<ConnectAiDialog open onOpenChange={() => {}} />);
    fireEvent.change(keyInput(), { target: { value: 'sk-test' } });
    fireEvent.click(screen.getByRole('button', { name: t('connect.submit') }));
    await screen.findByText(t('settings.keyNotSaved'));
    expect(screen.getByLabelText(t('settings.provider'))).toBeDefined();
  });

  it('loads the sample, then closes and reports it', async () => {
    importBpmnFile.mockResolvedValue(undefined);
    const onOpenChange = vi.fn();
    const onExploreSample = vi.fn();
    render(<ConnectAiDialog open onOpenChange={onOpenChange} onExploreSample={onExploreSample} />);
    fireEvent.click(screen.getByRole('button', { name: t('settings.exploreSample') }));
    await waitFor(() => expect(onExploreSample).toHaveBeenCalled());
    expect(importBpmnFile).toHaveBeenCalledWith(expect.any(String), 'sample.bpmn');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('can be closed without a key', () => {
    const onOpenChange = vi.fn();
    render(<ConnectAiDialog open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByRole('button', { name: t('common.cancel') }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
