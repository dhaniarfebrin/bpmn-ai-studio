import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/store/useAppStore';
import { FIELD_KINDS, type Field, type FormSpec } from '@/lib/forms/formSpec';
import { field, form } from '@/lib/forms/testUtils';
import { FormPaper } from './FormPaper';
import { FormPreview } from './FormPreview';

beforeEach(() => useAppStore.setState({ locale: 'en' }));
afterEach(cleanup);

const OPTIONS = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta' },
  { value: 'c', label: 'Gamma' },
  { value: 'd', label: 'Delta' },
  { value: 'e', label: 'Epsilon' },
];

/** One field of each kind with the props its control reads. */
function sample(kind: (typeof FIELD_KINDS)[number]): Field {
  const base = field(`k_${kind}`, { kind, label: `Label ${kind}` });
  switch (kind) {
    case 'text':
      return { ...base, prefix: 'Rp', suffix: 'kg', format: 'email', placeholder: 'hint' };
    case 'textarea':
      return { ...base, rows: 5, rules: { maxLength: 100 } };
    case 'currency':
      return { ...base, currency: 'IDR' };
    case 'select':
      return { ...base, options: OPTIONS, searchable: true };
    case 'radio':
    case 'checklist':
      return { ...base, options: OPTIONS };
    case 'file':
      return { ...base, rules: { accept: ['pdf', '.csv'], maxSizeMb: 5, multiple: true } };
    case 'display':
      return { ...base, sourceTaskId: 't0' };
    case 'info':
      return { ...base, text: 'A note for the viewer', tone: 'warning' };
    default:
      return base;
  }
}

describe('every field kind', () => {
  for (const kind of FIELD_KINDS)
    for (const mode of ['edit', 'preview'] as const)
      it(`${kind} renders in the ${mode}`, () => {
        const spec = form([sample(kind)]);
        const { container } = render(
          <FormPaper form={spec} fallbackTitle="Task" view={mode} nameOf={() => 'Earlier task'} />
        );
        const node = container.querySelector(`[data-field-kind="${kind}"]`);
        expect(node, kind).not.toBeNull();
        if (kind === 'info') expect(screen.getByText('A note for the viewer')).toBeTruthy();
        else if (kind !== 'divider')
          expect(screen.getAllByText(`Label ${kind}`).length).toBeGreaterThan(0);
      });
});

describe('edit view', () => {
  it('shows the key, the required mark, a condition chip and half-width spans', () => {
    const spec: FormSpec = form([
      field('leaveType', {
        kind: 'select',
        label: 'Leave type',
        required: true,
        options: OPTIONS.slice(0, 2),
      }),
      field('startDate', { kind: 'date', label: 'Start', width: 'half' }),
      field('endDate', { kind: 'date', label: 'End', width: 'half' }),
      field('reason', {
        kind: 'textarea',
        label: 'Reason',
        showIf: { field: 'leaveType', op: 'eq', value: 'b' },
      }),
    ]);
    const { container } = render(<FormPaper form={spec} fallbackTitle="Task" view="edit" />);
    expect(screen.getByText('leaveType')).toBeTruthy();
    expect(container.querySelector('.ff-req')).not.toBeNull();
    // The chip names the option the way the field shows it, not by its value.
    expect(screen.getByText('Shown if Leave type is Beta')).toBeTruthy();
    expect(container.querySelectorAll('.ff-w3')).toHaveLength(2);
  });

  it('lists four options of a radio and counts the rest', () => {
    render(<FormPaper form={form([sample('radio')])} fallbackTitle="Task" view="edit" />);
    expect(screen.getByText('+1 more')).toBeTruthy();
  });

  it('shows the title, the description and the field count', () => {
    const spec = {
      ...form([field('a'), field('b'), { ...field('s'), kind: 'section' as const }]),
      title: 'My form',
      description: 'About it',
    };
    render(<FormPaper form={spec} fallbackTitle="Task" view="edit" />);
    expect(screen.getByRole('heading', { name: 'My form' })).toBeTruthy();
    expect(screen.getByText('About it')).toBeTruthy();
    expect(screen.getByText('2 fields')).toBeTruthy();
  });
});

describe('preview field count', () => {
  it('counts a field from an earlier step like the badge does', () => {
    const spec = form([
      field('a'),
      { ...field('d'), kind: 'display' as const, sourceTaskId: 't0' },
      { ...field('s'), kind: 'section' as const },
      { ...field('i'), kind: 'info' as const },
    ]);
    render(<FormPreview form={spec} />);
    expect(screen.getByText('2 fields')).toBeTruthy();
  });
});

describe('live preview', () => {
  const spec = form([
    field('leaveType', {
      kind: 'select',
      label: 'Leave type',
      required: true,
      options: OPTIONS.slice(0, 2),
    }),
    field('reason', {
      kind: 'textarea',
      label: 'Reason',
      showIf: { field: 'leaveType', op: 'eq', value: 'b' },
    }),
    field('name', { label: 'Name', required: true }),
  ]);

  it('hides a field until its condition holds', () => {
    render(<FormPreview form={spec} />);
    expect(screen.queryByText('Reason')).toBeNull();
    fireEvent.change(screen.getByLabelText(/Leave type/), { target: { value: 'b' } });
    expect(screen.getByText('Reason')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Leave type/), { target: { value: 'a' } });
    expect(screen.queryByText('Reason')).toBeNull();
  });

  it('shows an error after blur, and a summary with the first wrong field on submit', () => {
    render(<FormPreview form={spec} />);
    const name = screen.getByLabelText(/Name/);
    fireEvent.blur(name);
    expect(screen.getAllByText('This is required')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(screen.getAllByText('This is required')).toHaveLength(2);
    expect(screen.getByRole('alert').textContent).toContain('Check 2 fields');
  });

  it('sends nothing: a valid form only says it is a preview', () => {
    render(<FormPreview form={spec} />);
    fireEvent.change(screen.getByLabelText(/Leave type/), { target: { value: 'a' } });
    fireEvent.change(screen.getByLabelText(/Name/), { target: { value: 'Rina' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(screen.getByText('Preview only: nothing is sent.')).toBeTruthy();
  });

  it('starts from the defaults and Reset puts them back', () => {
    const withDefault = form([field('city', { label: 'City', defaultValue: 'Bandung' })]);
    render(<FormPreview form={withDefault} />);
    const input = screen.getByLabelText(/City/) as HTMLInputElement;
    expect(input.value).toBe('Bandung');
    fireEvent.change(input, { target: { value: 'Jakarta' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect((screen.getByLabelText(/City/) as HTMLInputElement).value).toBe('Bandung');
  });

  it('answers a yes/no with two buttons and counts false as an answer', () => {
    const yesNo = form([field('ok', { kind: 'boolean', label: 'Approve?', required: true })]);
    render(<FormPreview form={yesNo} />);
    const group = screen.getByRole('group', { name: /Approve/ });
    fireEvent.click(within(group).getByRole('button', { name: 'No' }));
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(screen.queryByText('This is required')).toBeNull();
  });

  it('speaks Indonesian when the language is Indonesian', () => {
    useAppStore.setState({ locale: 'id' });
    render(<FormPreview form={form([field('name', { label: 'Nama', required: true })])} />);
    fireEvent.click(screen.getByRole('button', { name: 'Kirim' }));
    expect(screen.getByText('Wajib diisi')).toBeTruthy();
    expect(screen.getByText('Periksa 1 isian sebelum mengirim.')).toBeTruthy();
  });

  it('uses the submit label of the form', () => {
    render(<FormPreview form={{ ...form([field('a')]), submitLabel: 'Send request' }} />);
    expect(screen.getByRole('button', { name: 'Send request' })).toBeTruthy();
  });
});
