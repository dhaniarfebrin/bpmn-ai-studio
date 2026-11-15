import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AccountMenu } from './AccountMenu';

afterEach(cleanup);

const open = () => fireEvent.click(screen.getByTestId('cloud-account'));

describe('AccountMenu', () => {
  it('opens with the email, About and Sign out', () => {
    render(<AccountMenu email="ana@example.com" onSignOut={() => {}} />);
    expect(screen.queryByRole('menu')).toBeNull();
    open();
    expect(screen.getByRole('menu').textContent).toContain('Signed in as ana@example.com');
    expect(screen.getByTestId('cloud-about')).toBeTruthy();
    expect(screen.getByTestId('cloud-sign-out')).toBeTruthy();
  });

  it('closes on Escape and on a click outside', () => {
    render(<AccountMenu email={null} onSignOut={() => {}} />);
    open();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    open();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('About opens the dialog and closes the menu', () => {
    render(<AccountMenu email={null} onSignOut={() => {}} />);
    open();
    fireEvent.click(screen.getByTestId('cloud-about'));
    expect(screen.getByTestId('about-dialog')).toBeTruthy();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('Sign out calls the handler', () => {
    const onSignOut = vi.fn();
    render(<AccountMenu email={null} onSignOut={onSignOut} />);
    open();
    fireEvent.click(screen.getByTestId('cloud-sign-out'));
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });
});
