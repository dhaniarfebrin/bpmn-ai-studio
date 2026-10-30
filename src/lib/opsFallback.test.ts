import { describe, expect, it } from 'vitest';
import { classifyOpsFallback, describeOpsFallback, parseOpsFallback } from './opsFallback';
import { PlanApplyError, PlanFormatError } from './richGraphOps';

describe('classifyOpsFallback', () => {
  it('maps the typed plan errors', () => {
    expect(classifyOpsFallback(new PlanFormatError('x'), 'propose', [])).toBe('format');
    expect(classifyOpsFallback(new PlanApplyError('x', 'unsupported'), 'apply', [])).toBe('apply-unsupported');
  });

  it('tells new semantic issues from ones the base graph had', () => {
    const error = new PlanApplyError('x', 'semantic', ['a', 'b']);
    expect(classifyOpsFallback(error, 'apply', ['a', 'b', 'c'])).toBe('apply-semantic-preexisting');
    expect(classifyOpsFallback(error, 'apply', ['a'])).toBe('apply-semantic-new');
    expect(classifyOpsFallback(error, 'apply', [])).toBe('apply-semantic-new');
  });

  it('reads an untyped error by the phase it came from', () => {
    expect(classifyOpsFallback(new Error('503'), 'propose', [])).toBe('provider');
    expect(classifyOpsFallback(new TypeError('patch is undefined'), 'apply', [])).toBe('apply-unsupported');
    expect(classifyOpsFallback(new PlanFormatError('x'), 'full', [])).toBe('full-edit');
  });
});

describe('describeOpsFallback', () => {
  it('round-trips the class and bounds the message', () => {
    const detail = describeOpsFallback('format', new Error(`line one\n${'x'.repeat(500)}`));
    expect(detail.length).toBeLessThanOrEqual('format: '.length + 200);
    expect(detail).not.toContain('\n');
    expect(parseOpsFallback(detail)).toBe('format');
    expect(parseOpsFallback('Usage: nope')).toBeUndefined();
    expect(parseOpsFallback(undefined)).toBeUndefined();
  });
});
