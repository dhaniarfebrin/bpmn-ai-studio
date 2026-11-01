import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/store/useAppStore';
import type { MergeResult } from '@/lib/forms/formMerge';
import { field, form } from '@/lib/forms/testUtils';
import { reviewMarks } from './formHelpers';
import { FormPaper } from './FormPaper';

beforeEach(() => useAppStore.setState({ locale: 'en' }));
afterEach(cleanup);

const merge = (spec: ReturnType<typeof form>, patch: Partial<MergeResult> = {}): MergeResult => ({
  spec,
  summary: { added: 0, updated: 0, removed: 0, kept: 0 },
  addedIds: [],
  updatedIds: [],
  removed: [],
  ...patch,
});

describe('reviewMarks', () => {
  it('marks added, changed and the fields the user wrote or edited', () => {
    const spec = form([
      field('a', { origin: 'ai' }),
      field('b', { origin: 'ai' }),
      field('c', { origin: 'user' }),
      field('d', { origin: 'ai', edited: true }),
      field('e', { origin: 'ai' }),
    ]);
    const marks = reviewMarks(spec, merge(spec, { addedIds: ['id_a'], updatedIds: ['id_b'] }));
    expect(marks).toEqual({ id_a: 'new', id_b: 'changed', id_c: 'yours', id_d: 'yours' });
  });
});

describe('FormPaper in review', () => {
  it('shows the chips, and removed fields struck out at the end', () => {
    const spec = form([
      field('a', { origin: 'ai', label: 'Alpha' }),
      field('c', { origin: 'user', label: 'Gamma' }),
    ]);
    const gone = field('z', { origin: 'ai', label: 'Zulu' });
    render(
      <FormPaper
        form={spec}
        fallbackTitle="Task"
        view="overview"
        review={merge(spec, { addedIds: ['id_a'], removed: [gone] })}
      />
    );
    expect(screen.getByText('New')).toBeTruthy();
    expect(screen.getByText('Yours')).toBeTruthy();
    const removed = screen.getByTestId('form-removed');
    expect(removed.textContent).toContain('Zulu');
    expect(removed.textContent).toContain('Removed');
  });
});

describe('FormPaper while the model writes', () => {
  it('shows one ghost card per draft field and a skeleton after them', () => {
    render(
      <FormPaper
        form={undefined}
        fallbackTitle="Review request"
        view="overview"
        progress="writing"
        draft={{
          taskId: 't',
          done: false,
          fields: [
            { key: 'fullName', kind: 'text', label: 'Full name' },
            { key: 'age', kind: 'number' },
          ],
        }}
      />
    );
    expect(screen.getAllByTestId('form-ghost')).toHaveLength(2);
    expect(screen.getByText('Full name')).toBeTruthy();
    // A draft field with no label yet falls back to its key.
    expect(screen.getByText('age')).toBeTruthy();
    expect(screen.getAllByTestId('form-skeleton')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Review request' })).toBeTruthy();
  });

  it('shows skeletons and a note for a task the model has not reached', () => {
    render(
      <FormPaper form={undefined} fallbackTitle="Later task" view="overview" progress="queued" />
    );
    expect(screen.getAllByTestId('form-skeleton')).toHaveLength(3);
    expect(screen.getByText('Waiting for the AI to reach this task…')).toBeTruthy();
  });

  it('shows the empty slot when there is no form and nothing is writing', () => {
    render(
      <FormPaper
        form={undefined}
        fallbackTitle="Task"
        view="overview"
        empty={<p>Nothing here</p>}
      />
    );
    expect(screen.getByText('Nothing here')).toBeTruthy();
    expect(screen.queryByTestId('form-skeleton')).toBeNull();
  });
});
