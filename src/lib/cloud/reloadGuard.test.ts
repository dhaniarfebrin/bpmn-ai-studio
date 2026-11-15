import { afterEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/store/useAppStore';
import { canReloadPage, inputAtRisk } from './reloadGuard';

afterEach(() => {
  document.body.innerHTML = '';
  useAppStore.setState({ assistantBusy: false });
});

describe('reload guard', () => {
  it('is safe on an idle page', () => {
    expect(canReloadPage()).toBe(true);
  });
  it('blocks while the assistant is busy', () => {
    useAppStore.setState({ assistantBusy: true });
    expect(canReloadPage()).toBe(false);
  });
  it('blocks on unsent textarea text, allows an empty one', () => {
    const area = document.createElement('textarea');
    document.body.appendChild(area);
    expect(inputAtRisk()).toBe(false);
    area.value = 'hello';
    expect(inputAtRisk()).toBe(true);
  });
  it('blocks on a focused field with a changed value only', () => {
    const input = document.createElement('input');
    input.defaultValue = 'Name';
    document.body.appendChild(input);
    input.focus();
    expect(inputAtRisk()).toBe(false);
    input.value = 'Name 2';
    expect(inputAtRisk()).toBe(true);
  });
});
