import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { t } from '@/i18n';
import { useAppStore } from '@/store/useAppStore';
import { clearDiagnostics, getDiagnostics } from '@/lib/diagnostics';
import type { ProviderId } from '@/lib/providers';
import type { Locale } from '@/i18n';
import { SettingsModal } from './SettingsModal';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  useAppStore.setState({ locale: 'en', provider: 'deepseek', isConfigured: false, richGraph: null, rememberKey: true, apiKey: '' });
});
afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
  useAppStore.setState({ richGraph: null, locale: 'en' });
  clearDiagnostics();
});

describe('SettingsModal tabs', () => {
  const tab = (name: string) => screen.getByRole('tab', { name });

  it('opens on the AI tab with the key form, provider and remember key, and no language', () => {
    render(<SettingsModal open onOpenChange={() => {}} />);
    expect(screen.getByRole('dialog').textContent).toContain(t('settings.title'));
    expect(tab(t('settings.tab.ai')).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByLabelText(t('settings.apiKeyLabel'))).toBeDefined();
    expect(screen.getByLabelText(t('settings.provider'))).toBeDefined();
    expect(screen.getByRole('checkbox', { name: t('settings.rememberKey') })).toBeDefined();
    expect(screen.getByRole('button', { name: t('settings.testConnection') })).toBeDefined();
    expect(screen.queryByLabelText(t('settings.language'))).toBeNull();
    expect(screen.queryByRole('button', { name: t('settings.exploreSample') })).toBeNull();
  });

  it('General shows the build version and the creator', () => {
    render(<SettingsModal open onOpenChange={() => {}} />);
    fireEvent.click(tab(t('settings.tab.general')));
    const about = screen.getByTestId('settings-about').textContent ?? '';
    expect(about).toContain('Dhaniar Febrin');
    expect(about).toMatch(/Version \d+\.\d+\.\d+ \(/);
  });

  it('General holds the language and the import note, and switching applies immediately', () => {
    render(<SettingsModal open onOpenChange={() => {}} />);
    fireEvent.click(tab(t('settings.tab.general')));
    expect(tab(t('settings.tab.general')).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByLabelText(t('settings.apiKeyLabel'))).toBeNull();
    expect(screen.getByText(t('settings.importSupported'))).toBeDefined();
    fireEvent.change(screen.getByLabelText(t('settings.language')), { target: { value: 'id' } });
    expect(useAppStore.getState().locale).toBe('id');
  });

  it('keeps a typed key when switching tabs and back', () => {
    render(<SettingsModal open onOpenChange={() => {}} />);
    fireEvent.change(screen.getByLabelText(t('settings.apiKeyLabel')), { target: { value: 'sk-typed' } });
    fireEvent.click(tab(t('settings.tab.general')));
    fireEvent.click(tab(t('settings.tab.ai')));
    expect((screen.getByLabelText(t('settings.apiKeyLabel')) as HTMLInputElement).value).toBe('sk-typed');
  });

  it('shows the model tip only for a provider other than DeepSeek', () => {
    useAppStore.setState({ provider: 'openai' });
    render(<SettingsModal open onOpenChange={() => {}} />);
    expect(screen.getByText(t('settings.modelTip'))).toBeDefined();
    cleanup();
    useAppStore.setState({ provider: 'deepseek' });
    render(<SettingsModal open onOpenChange={() => {}} />);
    expect(screen.queryByText(t('settings.modelTip'))).toBeNull();
  });

  it('lists the steps to get a key one per line, in both languages', () => {
    render(<SettingsModal open onOpenChange={() => {}} />);
    const steps = () => screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(steps()).toEqual([
      'Sign up at platform.deepseek.com.',
      'Top up a small prepaid balance.',
      'Create an API key and paste it here.',
    ]);
    cleanup();
    useAppStore.setState({ locale: 'id' });
    render(<SettingsModal open onOpenChange={() => {}} />);
    expect(steps()).toHaveLength(3);
    expect(steps()[0]).toMatch(/^Daftar di platform\.deepseek\.com/);
  });

  it('saves on Enter in the key field', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ data: [{ id: 'deepseek-flash' }] })));
    const onOpenChange = vi.fn();
    render(<SettingsModal open onOpenChange={onOpenChange} />);
    const input = screen.getByLabelText(t('settings.apiKeyLabel'));
    fireEvent.change(input, { target: { value: 'sk-test' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(useAppStore.getState().apiKey).toBe('sk-test');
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
