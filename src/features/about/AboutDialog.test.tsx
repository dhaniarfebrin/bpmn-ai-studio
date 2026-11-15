import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { setCurrentLocale } from '@/i18n';
import { APP_INFO, versionLabel } from '@/lib/appInfo';
import { AboutDialog } from './AboutDialog';

afterEach(() => {
  cleanup();
  setCurrentLocale('en');
});

describe('AboutDialog', () => {
  it('shows the version, the creator and safe external links', () => {
    render(<AboutDialog open onOpenChange={() => {}} />);
    expect(screen.getByTestId('about-version').textContent).toBe(`Version ${versionLabel()}`);
    expect(screen.getByRole('dialog').textContent).toContain(`Made by ${APP_INFO.author}`);
    for (const name of ['GitHub', 'LinkedIn', 'Instagram', 'Email']) {
      const link = screen.getByRole('link', { name });
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    }
    expect(screen.getByRole('dialog').textContent).toContain('MIT License');
  });

  it('is translated to Indonesian', () => {
    setCurrentLocale('id');
    render(<AboutDialog open onOpenChange={() => {}} />);
    expect(screen.getByTestId('about-version').textContent).toBe(`Versi ${versionLabel()}`);
    expect(screen.getByRole('dialog').textContent).toContain(`Dibuat oleh ${APP_INFO.author}`);
  });
});
