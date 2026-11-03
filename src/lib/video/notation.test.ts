import { describe, expect, it } from 'vitest';
import { en } from '../../i18n/en';
import { id } from '../../i18n/id';
import { NodeType } from '../graphSchema';
import {
  captionFor,
  EVENT_LABEL_KEY,
  labelFor,
  multiOf,
  NODE_LABEL_KEY,
  notationChips,
  timerWords,
} from './notation';
import { trEn } from './testkit';
import type { El } from './types';

const EVENT_DEFS = Object.keys(EVENT_LABEL_KEY) as (keyof typeof EVENT_LABEL_KEY)[];

describe('notation registry', () => {
  it('has a label in both languages for every node type and event definition', () => {
    for (const type of NodeType.options) {
      const key = NODE_LABEL_KEY[type];
      expect((en as Record<string, string>)[key], type).toBeTruthy();
      expect((id as Record<string, string>)[key], type).toBeTruthy();
    }
    for (const def of EVENT_DEFS)
      expect((en as Record<string, string>)[EVENT_LABEL_KEY[def]], def).toBeTruthy();
  });

  it('labels every node type and event definition without a missing key', () => {
    for (const type of NodeType.options) {
      expect(labelFor({ type }, trEn).length, type).toBeGreaterThan(0);
      for (const eventDefinition of EVENT_DEFS)
        expect(labelFor({ type, eventDefinition }, trEn)).toBeTruthy();
    }
  });

  it('writes a caption for every node type, falling back to "{type}: {name}"', () => {
    for (const type of NodeType.options) {
      const el = { id: 'x', type, name: 'Thing' } as El;
      const caption = captionFor(el, trEn, { lane: 'Ops' });
      expect(caption).toContain('Thing');
      expect(caption.startsWith('Ops: ')).toBe(true);
    }
    const generic = captionFor({ id: 'x', type: 'bpmn:ServiceTask', name: 'Sync' } as El, trEn, {
      lane: '',
    });
    expect(generic).toBe('Service task: Sync');
  });

  it('words a timer duration and passes anything else through', () => {
    expect(timerWords('P3D', trEn)).toBe('3 days');
    expect(timerWords('PT1H30M', trEn)).toBe('1 hour, 30 minutes');
    expect(timerWords('P1W', trEn)).toBe('1 week');
    expect(timerWords('every monday', trEn)).toBe('every monday');
    expect(timerWords('P', trEn)).toBe('P');
    expect(timerWords(undefined, trEn)).toBe('');
  });

  it('says what a timer event waits for', () => {
    const el = {
      id: 't',
      type: 'bpmn:IntermediateCatchEvent',
      name: 'Cool off',
      eventDefinition: 'timer',
      timer: { type: 'duration', value: 'P2D' },
    } as El;
    expect(captionFor(el, trEn, { lane: '' })).toBe('Cool off: waits 2 days');
  });
});

describe('notation details', () => {
  it('says how a multi-instance task repeats, and leaves a standard loop alone', () => {
    const base = { id: 'm', type: 'bpmn:UserTask', name: 'Review' } as El;
    const par = { ...base, loop: { type: 'parallel', cardinality: '3' } } as El;
    expect(multiOf(par)).toBe('parallel');
    expect(multiOf({ ...base, loop: { type: 'standard' } } as El)).toBeUndefined();
    expect(notationChips(par, trEn).map((c) => c.k)).toEqual(['Repeats', 'Times']);
    expect(captionFor(par, trEn, { lane: '' })).toContain('all at the same time');
    expect(notationChips({ ...base, loop: { type: 'standard' } } as El, trEn)).toEqual([]);
  });

  it('names the process a call activity calls and marks a compensation handler', () => {
    const call = {
      id: 'c',
      type: 'bpmn:CallActivity',
      name: 'Credit check',
      calledElement: 'credit_check',
    } as El;
    expect(notationChips(call, trEn)).toEqual([{ k: 'Calls', v: 'credit_check' }]);
    expect(captionFor(call, trEn, { lane: '' })).toContain('calls "credit_check"');
    const undo = { id: 'u', type: 'bpmn:Task', name: 'Refund', isForCompensation: true } as El;
    expect(captionFor(undo, trEn, { lane: '' })).toContain('undoes earlier work');
  });
});
