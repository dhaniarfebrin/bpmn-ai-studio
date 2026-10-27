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

  it('renders nothing while closed', () => {
    render(<OnboardingGate open={false} onAcknowledge={() => {}} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
