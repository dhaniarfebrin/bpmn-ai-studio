import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { t } from '@/i18n';
import { SmallScreenNotice } from './SmallScreenNotice';

function setWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
}

beforeEach(() => sessionStorage.clear());
afterEach(() => {
  cleanup();
  setWidth(1024);
});

describe('SmallScreenNotice', () => {
  it('shows on a phone-sized screen', () => {
    setWidth(375);
    render(<SmallScreenNotice />);
    expect(screen.getByText(t('smallScreen.title'))).toBeDefined();
  });

  it('stays hidden on a laptop screen', () => {
    setWidth(1280);
    render(<SmallScreenNotice />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('stays hidden for the rest of the session after Continue anyway', () => {
    setWidth(375);
    render(<SmallScreenNotice />);
    fireEvent.click(screen.getByRole('button', { name: t('smallScreen.continue') }));
    expect(screen.queryByRole('dialog')).toBeNull();

    cleanup();
    render(<SmallScreenNotice />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
