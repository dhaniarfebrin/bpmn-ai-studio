import { describe, expect, it } from 'vitest';
import { getTemplate } from '@/features/chat/templates';
import { field, form } from '@/lib/forms/testUtils';
import { activeFormTask, formFieldChips, formFieldLabel } from './formChips';

const graph = getTemplate('leave-request', 'en');
const spec = () =>
  form([field('email', { label: 'Email' }), field('blank', { label: '  ' }), field('note')], 't_review');

describe('formFieldChips', () => {
  it('names a picked field with its task, in the order picked', () => {
    expect(formFieldChips(spec(), ['id_note', 'id_email'], 'Review request')).toEqual([
      { id: 'id_note', label: 'note · Review request' },
      { id: 'id_email', label: 'Email · Review request' },
    ]);
  });

  it('calls a field without a label "this field"', () => {
    expect(formFieldChips(spec(), ['id_blank'], 'Review request')[0].label).toBe(
      'this field · Review request'
    );
    expect(formFieldLabel({ label: '' }, ' Work ')).toBe('this field · Work');
  });

  it('skips ids that are not on the form and gives nothing without a form', () => {
    expect(formFieldChips(spec(), ['gone'], 'Work')).toEqual([]);
    expect(formFieldChips(undefined, ['id_email'], 'Work')).toEqual([]);
    expect(formFieldChips(spec(), [], 'Work')).toEqual([]);
  });
});

describe('activeFormTask', () => {
  it('keeps the active task when it is a User Task', () => {
    expect(activeFormTask(graph, 't_review')).toBe('t_review');
  });

  it('falls back to the first User Task in flow order', () => {
    expect(activeFormTask(graph, null)).toBe('t_form');
    expect(activeFormTask(graph, 'not-a-task')).toBe('t_form');
    expect(activeFormTask(graph, 'start')).toBe('t_form');
  });

  it('is null without a graph or without User Tasks', () => {
    expect(activeFormTask(null, 't_form')).toBeNull();
    expect(activeFormTask({ ...graph, elements: [], flows: [] }, 't_form')).toBeNull();
  });
});
