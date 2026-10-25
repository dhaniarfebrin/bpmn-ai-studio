import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { OnboardingGate } from './OnboardingGate';

afterEach(cleanup);

describe('OnboardingGate', () => {
  it('explains the privacy trade-offs and acknowledges', () => {
    const onAcknowledge = vi.fn();
    render(<OnboardingGate open onAcknowledge={onAcknowledge} />);

    expect(screen.getByRole('dialog')).toBeDefined();
    expect(screen.getByText(/Prompts and diagram content are sent/i)).toBeDefined();
    expect(screen.getByText(/stored in this browser's localStorage/i)).toBeDefined();
    expect(screen.getByText(/cannot revoke or delete your key/i)).toBeDefined();
    expect(screen.getByText(/Exports stay local/i)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'I understand' }));
    expect(onAcknowledge).toHaveBeenCalledOnce();
  });

  it('renders nothing while closed', () => {
    render(<OnboardingGate open={false} onAcknowledge={() => {}} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
