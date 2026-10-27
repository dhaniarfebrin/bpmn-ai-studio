import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { EmptyState } from './EmptyState';

afterEach(cleanup);

const EXAMPLES = [
  'Customer places an order online. The warehouse packs and ships it. Finance sends the invoice. If the item is out of stock, notify the customer and cancel the order.',
  'Proses pengajuan cuti: karyawan mengisi form, atasan menyetujui atau menolak, cuti lebih dari 5 hari perlu persetujuan HR, lalu sistem HRIS memotong saldo cuti.',
  'IT incident: a user reports a problem, the helpdesk triages it, and if it is not solved within 4 hours it is escalated to an engineer.',
];

describe('EmptyState', () => {
  it('shows the heading, hint and three examples', () => {
    render(<EmptyState onPick={() => {}} />);
    expect(screen.getByText('Describe a process in your own words')).toBeDefined();
    expect(
      screen.getByText(
        'You can also import a .bpmn file with the upload button, or ask questions once a diagram exists.',
      ),
    ).toBeDefined();
    expect(screen.getAllByRole('button')).toHaveLength(3);
  });

  it.each(EXAMPLES)('picks an example on click', (text) => {
    const onPick = vi.fn();
    render(<EmptyState onPick={onPick} />);
    fireEvent.click(screen.getByRole('button', { name: text }));
    expect(onPick).toHaveBeenCalledWith(text);
  });
});
