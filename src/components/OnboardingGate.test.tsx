import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { t } from '@/i18n';
import { OnboardingGate } from './OnboardingGate';

afterEach(cleanup);

describe('OnboardingGate', () => {
  it('explains the privacy trade-offs and acknowledges', () => {
    const onAcknowledge = vi.fn();
    render(<OnboardingGate open onAcknowledge={onAcknowledge} />);

    expect(screen.getByRole('dialog')).toBeDefined();
    expect(screen.getByText(t('onboarding.providerData'))).toBeDefined();
    expect(screen.getByText(t('onboarding.apiKey'))).toBeDefined();
    expect(screen.getByText(t('onboarding.noRevoke'))).toBeDefined();
    expect(screen.getByText(t('onboarding.exports'))).toBeDefined();
    expect(screen.getByText(/DeepSeek/)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: t('onboarding.accept') }));
    expect(onAcknowledge).toHaveBeenCalledOnce();
  });

  it('says there is no server only while cloud sync is off, and discloses the server when it is on', () => {
    vi.stubEnv('VITE_API_URL', '');
    render(<OnboardingGate open onAcknowledge={() => {}} />);
    expect(screen.getByText(t('onboarding.intro'))).toBeDefined();
    expect(screen.queryByText(t('onboarding.cloudData'))).toBeNull();
    cleanup();

    vi.stubEnv('VITE_API_URL', 'http://localhost:8080');
    vi.stubEnv('VITE_FIREBASE_API_KEY', 'k');
    vi.stubEnv('VITE_FIREBASE_AUTH_DOMAIN', 'p.firebaseapp.com');
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', 'p');
    render(<OnboardingGate open onAcknowledge={() => {}} />);
    expect(screen.getByText(t('onboarding.introCloud'))).toBeDefined();
    expect(screen.queryByText(t('onboarding.intro'))).toBeNull();
    expect(screen.getByText(t('onboarding.cloudData'))).toBeDefined();
    vi.unstubAllEnvs();
  });

  it('renders nothing while closed', () => {
    render(<OnboardingGate open={false} onAcknowledge={() => {}} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
