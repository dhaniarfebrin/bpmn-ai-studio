import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/store/useAppStore';
import { ResetConfirmModal } from './ResetConfirmModal';

afterEach(cleanup);

const mount = (decisionCount: number | undefined, onConfirm = vi.fn()) => {
  useAppStore.setState({ locale: 'en' });
  render(<ResetConfirmModal open onOpenChange={vi.fn()} decisionCount={decisionCount} onConfirm={onConfirm} />);
  return onConfirm;
};

describe('ResetConfirmModal', () => {
  it('hides the decisions checkbox when there are none', () => {
    mount(0);
    expect(screen.queryByTestId('reset-also-decisions')).toBeNull();
  });

  it('shows it unchecked and confirms without deleting decisions by default', () => {
    const onConfirm = mount(1);
    const box = screen.getByTestId('reset-also-decisions') as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(screen.getByText('Also delete 1 decision')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reset Diagram' }));
    expect(onConfirm).toHaveBeenCalledWith(false);
  });

  it('passes true when the box is checked', () => {
    const onConfirm = mount(3);
    fireEvent.click(screen.getByTestId('reset-also-decisions'));
    fireEvent.click(screen.getByRole('button', { name: 'Reset Diagram' }));
    expect(onConfirm).toHaveBeenCalledWith(true);
  });
});
