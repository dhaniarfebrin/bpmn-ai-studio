import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { t } from '@/i18n';
import { useAppStore } from '@/store/useAppStore';
import { listTemplates } from '../templates';
import { EmptyState } from './EmptyState';

afterEach(cleanup);

const KEYS = ['empty.example1', 'empty.example2', 'empty.example3'] as const;
const CUTI =
  'Proses pengajuan cuti: karyawan mengisi form, atasan menyetujui atau menolak, cuti lebih dari 5 hari perlu persetujuan HR, lalu sistem HRIS memotong saldo cuti.';

afterEach(() => useAppStore.setState({ locale: 'en' }));

describe('EmptyState', () => {
  it('shows the heading, lead and three examples', () => {
    render(<EmptyState onPick={() => {}} />);
    expect(screen.getByText(t('empty.heading'))).toBeDefined();
    expect(
      screen.getByText(t('empty.hint')),
    ).toBeDefined();
    expect(screen.getAllByRole('button')).toHaveLength(3);
  });

  it.each(KEYS)('shows a short label and picks the full example on click (%s)', (key) => {
    const onPick = vi.fn();
    render(<EmptyState onPick={onPick} />);
    fireEvent.click(screen.getByRole('button', { name: t(`${key}Label`) }));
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
    expect(t('empty.heading')).toBe('Proses apa yang ingin Anda petakan?');
  });

  it('shows the interview button only when the caller can start it, and calls it on click', () => {
    const { rerender } = render(<EmptyState onPick={() => {}} />);
    expect(screen.queryByRole('button', { name: t('interview.start') })).toBeNull();
    const onInterview = vi.fn();
    rerender(<EmptyState onPick={() => {}} onInterview={onInterview} />);
    fireEvent.click(screen.getByRole('button', { name: t('interview.start') }));
    expect(onInterview).toHaveBeenCalledTimes(1);
  });

  describe('templates', () => {
    it('shows the heading and every template with its title and summary', () => {
      render(<EmptyState onPick={() => {}} onTemplate={() => {}} />);
      expect(screen.getByText(t('templates.heading'))).toBeDefined();
      const templates = listTemplates('en');
      expect(templates).toHaveLength(10);
      for (const item of templates) {
        expect(screen.getByText(item.title)).toBeDefined();
        expect(screen.getByText(item.summary)).toBeDefined();
      }
    });

    it('calls onTemplate with the template id and does not pick an example', () => {
      const onPick = vi.fn();
      const onTemplate = vi.fn();
      render(<EmptyState onPick={onPick} onTemplate={onTemplate} />);
      fireEvent.click(screen.getByRole('button', { name: /^Leave request/ }));
      expect(onTemplate).toHaveBeenCalledWith('leave-request');
      expect(onPick).not.toHaveBeenCalled();
    });

    it('lists the templates in Indonesian when the locale is id', () => {
      useAppStore.setState({ locale: 'id' });
      render(<EmptyState onPick={() => {}} onTemplate={() => {}} />);
      expect(screen.getByText('Atau mulai dari template')).toBeDefined();
      expect(screen.getByRole('button', { name: /^Pengajuan cuti(?!:)/ })).toBeDefined();
    });
  });
});
