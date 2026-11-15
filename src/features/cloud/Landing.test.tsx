import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Landing } from './Landing';
import { useAppStore } from '@/store/useAppStore';
import type { AuthProvider } from '@/lib/cloud/authClient';

afterEach(() => {
  cleanup();
  useAppStore.getState().setLocale('en');
});

const authWith = (signIn: () => Promise<void>): AuthProvider => ({
  signIn,
  signOut: async () => {},
  getToken: async () => null,
  onChange: () => () => {},
});

describe('Landing', () => {
  it.each(['landing-sign-in', 'landing-sign-in-bottom'])('signs in with %s', (testId) => {
    const signIn = vi.fn(async () => {});
    render(<Landing auth={authWith(signIn)} />);
    fireEvent.click(screen.getByTestId(testId));
    expect(signIn).toHaveBeenCalledOnce();
  });

  it('shows every section', () => {
    render(<Landing auth={authWith(async () => {})} />);
    for (const id of ['hero', 'demo', 'how', 'templates', 'features', 'audience', 'trust', 'faq']) {
      expect(screen.getByTestId(`landing-${id}`)).toBeTruthy();
    }
    expect(screen.getAllByRole('img')).toHaveLength(4);
  });

  it('switches the language, including the screenshots', () => {
    render(<Landing auth={authWith(async () => {})} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Describe the process. Get the diagram.');
    expect(screen.getAllByRole('img')[0].getAttribute('src')).toBe('/landing/chat-to-diagram-en.webp');
    fireEvent.click(screen.getByTestId('landing-language'));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Ceritakan prosesnya. Dapatkan diagramnya.');
    expect(screen.getAllByRole('img')[0].getAttribute('src')).toBe('/landing/chat-to-diagram-id.webp');
  });

  it('shows an error line when sign-in fails', async () => {
    render(<Landing auth={authWith(async () => Promise.reject(new Error('popup blocked')))} />);
    fireEvent.click(screen.getByTestId('landing-sign-in'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Sign-in did not finish'));
  });
});
