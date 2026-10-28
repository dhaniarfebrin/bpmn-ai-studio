import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { t } from '@/i18n';
import { useAppStore } from '@/store/useAppStore';
import { EmptyState } from './EmptyState';

afterEach(cleanup);

const KEYS = ['empty.example1', 'empty.example2', 'empty.example3'] as const;
const CUTI =
  'Proses pengajuan cuti: karyawan mengisi form, atasan menyetujui atau menolak, cuti lebih dari 5 hari perlu persetujuan HR, lalu sistem HRIS memotong saldo cuti.';

afterEach(() => useAppStore.setState({ locale: 'en' }));

describe('EmptyState', () => {
  it('shows the heading, hint and three examples', () => {
    render(<EmptyState onPick={() => {}} />);
    expect(screen.getByText(t('empty.heading'))).toBeDefined();
    expect(
      screen.getByText(t('empty.hint')),
    ).toBeDefined();
    expect(screen.getAllByRole('button')).toHaveLength(3);
  });

  it.each(KEYS)('picks an example on click (%s)', (key) => {
    const onPick = vi.fn();
    render(<EmptyState onPick={onPick} />);
    fireEvent.click(screen.getByRole('button', { name: t(key) }));
    expect(onPick).toHaveBeenCalledWith(t(key));
  });

  it('keeps the Indonesian example identical and translates the others', () => {
    const english = KEYS.map((key) => t(key));
    useAppStore.setState({ locale: 'id' });
    const indonesian = KEYS.map((key) => t(key));
    expect(english[1]).toBe(CUTI);
    expect(indonesian[1]).toBe(CUTI);
    expect(indonesian[0]).not.toBe(english[0]);
    expect(indonesian[2]).not.toBe(english[2]);
  });

  it('re-renders in Indonesian when the locale changes', () => {
    render(<EmptyState onPick={() => {}} />);
    act(() => useAppStore.setState({ locale: 'id' }));
    expect(screen.getByText(t('empty.heading'))).toBeDefined();
    expect(t('empty.heading')).toMatch(/^Jelaskan/);
  });
});
