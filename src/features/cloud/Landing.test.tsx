import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Landing } from './Landing';
import type { AuthProvider } from '@/lib/cloud/authClient';

afterEach(cleanup);

const authWith = (signIn: () => Promise<void>): AuthProvider => ({
  signIn,
  signOut: async () => {},
  getToken: async () => null,
  onChange: () => () => {},
});

describe('Landing', () => {
  it('signs in with the button', () => {
    const signIn = vi.fn(async () => {});
    render(<Landing auth={authWith(signIn)} />);
    fireEvent.click(screen.getByTestId('landing-sign-in'));
    expect(signIn).toHaveBeenCalledOnce();
  });

  it('shows an error line when sign-in fails', async () => {
    render(<Landing auth={authWith(async () => Promise.reject(new Error('popup blocked')))} />);
    fireEvent.click(screen.getByTestId('landing-sign-in'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Sign-in did not finish'));
  });
});
