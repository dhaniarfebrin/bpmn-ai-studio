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
    expect(screen.getAllByTestId('landing-demo-image')).toHaveLength(1);
    expect(screen.getAllByRole('button', { pressed: false })).toHaveLength(3);
  });

  it('switches the language, including the screenshots', () => {
    render(<Landing auth={authWith(async () => {})} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Describe the process. Get the diagram.');
    expect(screen.getByTestId('landing-demo-image').getAttribute('src')).toBe('/landing/chat-to-diagram-en.webp');
    fireEvent.click(screen.getByTestId('landing-language'));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Ceritakan prosesnya. Dapatkan diagramnya.');
    expect(screen.getByTestId('landing-demo-image').getAttribute('src')).toBe('/landing/chat-to-diagram-id.webp');
  });

  it('switches the demo screenshot and caption with the tabs', () => {
    render(<Landing auth={authWith(async () => {})} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit by chat' }));
    expect(screen.getByRole('button', { name: 'Edit by chat' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('landing-demo-image').getAttribute('src')).toBe('/landing/edit-by-chat-en.webp');
    expect(screen.getByTestId('landing-demo-caption').textContent).toBe('Change it by chatting.');
    expect(screen.getAllByTestId('landing-demo-image')).toHaveLength(1);
  });

  it('shows an error line when sign-in fails', async () => {
    render(<Landing auth={authWith(async () => Promise.reject(new Error('popup blocked')))} />);
    fireEvent.click(screen.getByTestId('landing-sign-in'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Sign-in did not finish'));
  });
});
