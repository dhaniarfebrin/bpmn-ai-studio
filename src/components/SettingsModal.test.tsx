import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/features/bpmn/BpmnModelerContext', () => ({
  useBpmnModeler: () => ({ importBpmnFile: vi.fn() }),
}));

import { getTemplate } from '@/features/chat/templates';
import { t } from '@/i18n';
import { useAppStore } from '@/store/useAppStore';
import { clearDiagnostics, getDiagnostics } from '@/lib/diagnostics';
import type { ProviderId } from '@/lib/providers';
import type { Locale } from '@/i18n';
import { SettingsModal } from './SettingsModal';

const templateButton = () => screen.queryByRole('button', { name: t('settings.startFromTemplate') });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  useAppStore.setState({ locale: 'en', isConfigured: false, richGraph: null, rememberKey: true, apiKey: '' });
});
afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
  useAppStore.setState({ richGraph: null, locale: 'en' });
  clearDiagnostics();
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

describe('SettingsModal saving a DeepSeek key', () => {
  const save = async (status: number) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status })));
    useAppStore.setState({ provider: 'deepseek' });
    const onOpenChange = vi.fn();
    render(<SettingsModal open onOpenChange={onOpenChange} />);
    fireEvent.change(screen.getByLabelText(t('settings.apiKeyLabel')), { target: { value: 'sk-test' } });
    fireEvent.click(screen.getByRole('button', { name: t('settings.save') }));
    return onOpenChange;
  };

  it('does not save a rejected key and shows the key-not-saved notice', async () => {
    const onOpenChange = await save(401);
    await screen.findByText(t('settings.keyNotSaved'));
    expect(useAppStore.getState().apiKey).toBe('');
    expect(useAppStore.getState().isConfigured).toBe(false);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('still saves the key when the model list is down (5xx), and says it was not verified', async () => {
    const onOpenChange = await save(503);
    await screen.findByText(t('settings.keyUnverified', { provider: 'DeepSeek' }));
    expect(useAppStore.getState().apiKey).toBe('sk-test');
    expect(useAppStore.getState().isConfigured).toBe(true);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(screen.queryByText(t('settings.keyNotSaved'))).toBeNull();
    expect(getDiagnostics().some((e) => e.level === 'warn' && e.detail?.includes('503'))).toBe(true);
  });

  it('closes quietly when the model list answers', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ data: [{ id: 'deepseek-flash' }] })));
    useAppStore.setState({ provider: 'deepseek' });
    const onOpenChange = vi.fn();
    render(<SettingsModal open onOpenChange={onOpenChange} />);
    fireEvent.change(screen.getByLabelText(t('settings.apiKeyLabel')), { target: { value: 'sk-test' } });
    fireEvent.click(screen.getByRole('button', { name: t('settings.save') }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(screen.queryByText(t('settings.keyUnverified', { provider: 'DeepSeek' }))).toBeNull();
  });
});

describe('SettingsModal save errors are friendly, per provider and language', () => {
  const providers: Array<[ProviderId, string]> = [
    ['openai', 'OpenAI'],
    ['anthropic', 'Anthropic (Claude)'],
    ['gemini', 'Google Gemini'],
    ['deepseek', 'DeepSeek'],
  ];
  const locales: Locale[] = ['en', 'id'];

  const attemptSave = (provider: ProviderId, locale: Locale, failure: { status: number } | 'network') => {
    useAppStore.setState({ provider, locale });
    vi.stubGlobal(
      'fetch',
      failure === 'network'
        ? vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
        : vi.fn().mockResolvedValue(new Response('', { status: failure.status })),
    );
    const onOpenChange = vi.fn();
    render(<SettingsModal open onOpenChange={onOpenChange} />);
    fireEvent.change(screen.getByLabelText(t('settings.apiKeyLabel')), { target: { value: 'sk-test' } });
    fireEvent.click(screen.getByRole('button', { name: t('settings.save') }));
    return onOpenChange;
  };

  describe.each(locales)('%s', (locale) => {
    it.each(providers.flatMap(([id, name]) => [401, 403].map((status) => [id, name, status] as const)))(
      '%s %s: %i shows "key rejected" and saves nothing',
      async (id, name, status) => {
        const onOpenChange = attemptSave(id, locale, { status });
        await screen.findByText(t('errors.keyRejected', { provider: name }));
        expect(screen.queryByText(/Failed to fetch/)).toBeNull();
        expect(screen.getByText(t('settings.keyNotSaved'))).toBeDefined();
        expect(useAppStore.getState().apiKey).toBe('');
        expect(useAppStore.getState().isConfigured).toBe(false);
        expect(onOpenChange).not.toHaveBeenCalledWith(false);
        expect(getDiagnostics().some((e) => e.level === 'error' && /API error/.test(e.detail ?? ''))).toBe(true);
      },
    );

    it.each(providers.filter(([id]) => id !== 'deepseek'))(
      '%s: a 500 shows "provider is having problems" and saves nothing',
      async (id, name) => {
        attemptSave(id, locale, { status: 500 });
        await screen.findByText(t('errors.providerDown', { provider: name }));
        expect(screen.queryByText(/Failed to fetch/)).toBeNull();
        expect(useAppStore.getState().apiKey).toBe('');
      },
    );

    it.each(providers.filter(([id]) => id !== 'deepseek'))(
      '%s: a dropped connection shows "could not reach" and saves nothing',
      async (id, name) => {
        attemptSave(id, locale, 'network');
        await screen.findByText(t('errors.unreachable', { provider: name }));
        expect(screen.queryByText(/Failed to fetch/)).toBeNull();
        expect(useAppStore.getState().apiKey).toBe('');
      },
    );

    it.each([{ status: 500 }, 'network'] as const)(
      'deepseek: %j keeps the key and shows the "not verified" notice',
      async (failure) => {
        const onOpenChange = attemptSave('deepseek', locale, failure);
        await screen.findByText(t('settings.keyUnverified', { provider: 'DeepSeek' }));
        expect(useAppStore.getState().apiKey).toBe('sk-test');
        expect(useAppStore.getState().isConfigured).toBe(true);
        expect(onOpenChange).not.toHaveBeenCalledWith(false);
      },
    );
  });
});
