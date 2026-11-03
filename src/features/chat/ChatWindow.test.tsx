import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BpmnModelerProvider } from '@/features/bpmn/BpmnModelerContext';
import { useDmnStore } from '@/features/dmn/dmnStore';
import { resetPageState } from '@/lib/workspace';
import { useAppStore } from '@/store/useAppStore';
import { ChatWindow } from './ChatWindow';

const EXAMPLES_HEADING = 'What process do you want to map?';

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  Element.prototype.scrollIntoView = () => {};
  useAppStore.setState({ locale: 'en', richGraph: null, assistantSheetCollapsed: false });
  useDmnStore.setState(useDmnStore.getInitialState());
});
afterEach(cleanup);

const renderChat = () =>
  render(
    <BpmnModelerProvider>
      <ChatWindow />
    </BpmnModelerProvider>,
  );

describe('ChatWindow examples', () => {
  it('offers the examples on an empty start', () => {
    renderChat();
    expect(screen.getByText(EXAMPLES_HEADING)).toBeTruthy();
  });

  it('still offers them when stored decisions are left (a reset that kept them)', () => {
    useDmnStore.setState({ count: 1 });
    renderChat();
    expect(screen.getByText(EXAMPLES_HEADING)).toBeTruthy();
  });

  it('hides them while the Decisions workspace is open', () => {
    useDmnStore.setState({ count: 1, workspaceOpen: true });
    renderChat();
    expect(screen.queryByText(EXAMPLES_HEADING)).toBeNull();
  });
});
