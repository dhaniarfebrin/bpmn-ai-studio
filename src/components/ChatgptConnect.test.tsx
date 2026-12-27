// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { useAppStore } from '@/store/useAppStore';
import { ConnectAiDialog } from './ConnectAiDialog';
import { SettingsModal } from './SettingsModal';
import { loadChatgptStatus } from '@/lib/chatgpt/status';

vi.mock('@/features/bpmn/BpmnModelerContext', () => ({
  useBpmnModeler: () => ({ importBpmnFile: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe.each([
  ['connect dialog', () => <ConnectAiDialog open onOpenChange={() => {}} />],
  ['settings', () => <SettingsModal open onOpenChange={() => {}} />],
])('%s', (_name, dialog) => {
  it('offers ChatGPT in the local build only', () => {
    useAppStore.setState({ locale: 'en', provider: 'deepseek', apiKey: '' });
    render(dialog());
    expect(screen.queryByText('Continue with ChatGPT')).toBeNull();
    cleanup();

    vi.stubEnv('VITE_LOCAL_SERVER', '1');
    render(dialog());
    expect(screen.getByRole('button', { name: 'Continue with ChatGPT' })).toBeTruthy();
    expect(screen.getByLabelText('API Key')).toBeTruthy();
  });
});

it('shows Continue again when the sign-in ended while the app was open', async () => {
  vi.stubEnv('VITE_LOCAL_SERVER', '1');
  const signedIn = { signedIn: true, planEnabled: true, email: 'a@example.com', models: [{ id: 'gpt-x', label: 'GPT X' }] };
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(signedIn));
  vi.stubGlobal('fetch', fetchMock);
  await loadChatgptStatus();
  useAppStore.setState({ locale: 'en', provider: 'chatgpt', isConfigured: true });

  fetchMock.mockResolvedValue(Response.json({ signedIn: false, planEnabled: false, email: null, models: [] }));
  render(<ConnectAiDialog open onOpenChange={() => {}} />);
  expect(screen.queryByRole('button', { name: 'Continue with ChatGPT' })).toBeNull();
  expect(await screen.findByRole('button', { name: 'Continue with ChatGPT' })).toBeTruthy();
  expect(useAppStore.getState().isConfigured).toBe(false);
});
