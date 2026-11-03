import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/features/bpmn/BpmnModelerContext', () => ({
  useBpmnModeler: () => ({ getModeler: () => null }),
}));

import { onboarding } from '@/lib/video/testkit';
import { useAppStore } from '@/store/useAppStore';
import VideoDialog from './VideoDialog';
import { useVideoStore } from './videoStore';

const cost = () => screen.getByTestId('video-cost').textContent ?? '';

beforeEach(() => {
  localStorage.clear();
  useAppStore.setState({
    locale: 'en',
    richGraph: onboarding,
    provider: 'deepseek',
    composerModel: 'deepseek-flash',
    isConfigured: true,
    assistantBusy: false,
  });
  useVideoStore.setState({ open: true, selected: null, choices: {}, ai: false, height: 720, fps: 30, withRequirements: false, jobs: [], usage: null, notice: null, running: false });
});
afterEach(() => {
  cleanup();
  useAppStore.setState({ richGraph: null, isConfigured: false });
});

describe('VideoDialog cost block', () => {
  it('starts with the main scenario ticked and says 0 tokens while AI is off', () => {
    render(<VideoDialog />);
    expect((screen.getByLabelText(/Main scenario/) as HTMLInputElement).checked).toBe(true);
    expect(cost()).toContain('0 tokens, rendering runs in your browser');
  });

  it('shows tokens and a price when AI is on, and grows when a scenario is added', () => {
    render(<VideoDialog />);
    fireEvent.click(screen.getByLabelText('AI narration'));
    const first = cost();
    expect(first).toMatch(/~[\d,]+ input \+ ~[\d,]+ output tokens in 1 calls/);
    expect(first).toMatch(/< \$0\.01|≈ \$/);

    fireEvent.click(screen.getByLabelText('Message exchange between the parties'));
    const second = cost();
    expect(second).toContain('in 2 calls');
    const input = (text: string) => Number(/~([\d,]+) input/.exec(text)![1].replace(/,/g, ''));
    expect(input(second)).toBeGreaterThan(input(first));
  });

  it('shows tokens only for a model without a verified price', () => {
    useAppStore.setState({ composerModel: 'mystery-model' });
    render(<VideoDialog />);
    fireEvent.click(screen.getByLabelText('AI narration'));
    expect(cost()).toContain('Tokens only: the price of this model is unknown');
  });

  it('cannot turn narration on without an AI key', () => {
    useAppStore.setState({ isConfigured: false });
    render(<VideoDialog />);
    const box = screen.getByLabelText('AI narration') as HTMLInputElement;
    expect(box.disabled).toBe(true);
    expect(cost()).toContain('0 tokens');
  });

  it('lists a decision to set the main path', () => {
    render(<VideoDialog />);
    expect(screen.getByLabelText('Onboarding Path?')).toBeDefined();
  });
});

describe('VideoDialog selection and options', () => {
  it('drops alt and exc ids when a main-path choice changes, keeping the others', () => {
    useVideoStore.setState({ selected: ['main', 'messages', 'alt1', 'exc1'] });
    render(<VideoDialog />);
    const select = screen.getByLabelText('Onboarding Path?') as HTMLSelectElement;
    const other = Array.from(select.options).find((o) => o.value !== select.value)!;
    fireEvent.change(select, { target: { value: other.value } });
    const sel = useVideoStore.getState().selected!;
    expect(sel.some((id) => /^(alt|exc)\d+$/.test(id))).toBe(false);
    expect(sel).toEqual(expect.arrayContaining(['main', 'messages']));
  });

  it('selects all and none per group', () => {
    render(<VideoDialog />);
    const groups = ['main', 'messages', 'alt', 'exception'].filter(
      (g) => screen.queryByTestId(`video-select-all-${g}`)
    );
    expect(groups.length).toBeGreaterThan(0);
    const g = groups[0];
    fireEvent.click(screen.getByTestId(`video-select-all-${g}`));
    const after = useVideoStore.getState().selected!;
    fireEvent.click(screen.getByTestId(`video-select-none-${g}`));
    const none = useVideoStore.getState().selected!;
    expect(none.length).toBeLessThan(after.length);
  });

  it('has one requirements control that turns the video on and off', async () => {
    render(<VideoDialog />);
    expect(screen.getAllByLabelText(/requirements overview/i)).toHaveLength(1);
    fireEvent.click(screen.getByLabelText('Add a requirements overview video'));
    await waitFor(() => expect(screen.getByTestId('video-scenario-requirements')).toBeDefined());
    expect(screen.getAllByLabelText(/requirements overview/i)).toHaveLength(1);
    fireEvent.click(screen.getByLabelText('Requirements overview'));
    expect(useVideoStore.getState().withRequirements).toBe(false);
  });

  it('sets height and fps from a quality preset', () => {
    render(<VideoDialog />);
    fireEvent.click(screen.getByTestId('video-preset-smooth'));
    expect(useVideoStore.getState()).toMatchObject({ height: 1080, fps: 60 });
    fireEvent.click(screen.getByTestId('video-preset-quick'));
    expect(useVideoStore.getState()).toMatchObject({ height: 720, fps: 30 });
  });

  it('says "Render 1 video" for one scenario and "Render 2 videos" for two', () => {
    render(<VideoDialog />);
    expect(screen.getByTestId('video-render').textContent).toBe('Render 1 video');
    fireEvent.click(screen.getByLabelText('Message exchange between the parties'));
    expect(screen.getByTestId('video-render').textContent).toBe('Render 2 videos');
  });

  it('offers Download all only with two or more finished videos', () => {
    const job = (id: string) => ({ id, title: id, status: 'done' as const, progress: 1, narrated: false, blob: new Blob(['x']), container: 'mp4' as const });
    useVideoStore.setState({ jobs: [job('main')] });
    const { unmount } = render(<VideoDialog />);
    expect(screen.queryByTestId('video-download-all')).toBeNull();
    unmount();
    useVideoStore.setState({ jobs: [job('main'), job('messages')] });
    render(<VideoDialog />);
    expect(screen.getByTestId('video-download-all')).toBeDefined();
  });
});

describe('VideoDialog requirements video and preview', () => {
  it('adds the requirements overview when the box is ticked and counts it in the cost', async () => {
    render(<VideoDialog />);
    fireEvent.click(screen.getByLabelText('AI narration'));
    expect(cost()).toContain('in 1 calls');
    fireEvent.click(screen.getByLabelText('Add a requirements overview video'));
    await waitFor(() => expect(screen.getByTestId('video-scenario-requirements')).toBeDefined());
    expect((screen.getByLabelText('Requirements overview') as HTMLInputElement).checked).toBe(true);
    expect(cost()).toContain('in 2 calls');
    fireEvent.click(screen.getByLabelText('Requirements overview'));
    await waitFor(() => expect(screen.queryByTestId('video-scenario-requirements')).toBeNull());
    expect(cost()).toContain('in 1 calls');
  });

  it('shows a player for a finished video and frees its blob URL when it closes', () => {
    const made = vi.fn(() => 'blob:preview-1');
    const revoked = vi.fn();
    Object.assign(URL, { createObjectURL: made, revokeObjectURL: revoked });
    useVideoStore.setState({
      jobs: [{ id: 'main', title: 'Main', status: 'done', progress: 1, narrated: false, blob: new Blob(['x']), container: 'mp4' }],
    });
    render(<VideoDialog />);
    expect(screen.queryByTestId('video-preview')).toBeNull();
    fireEvent.click(screen.getByTestId('video-preview-main'));
    expect(screen.getByTestId('video-preview').getAttribute('src')).toBe('blob:preview-1');
    fireEvent.click(screen.getByTestId('video-preview-main'));
    expect(screen.queryByTestId('video-preview')).toBeNull();
    expect(revoked).toHaveBeenCalledWith('blob:preview-1');
  });

  it('hides the player while its video is re-rendered and frees the jobs on close', () => {
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:p'), revokeObjectURL: vi.fn() });
    const done = { id: 'main', title: 'Main', status: 'done' as const, progress: 1, narrated: false, blob: new Blob(['x']), container: 'mp4' as const };
    useVideoStore.setState({ jobs: [done] });
    render(<VideoDialog />);
    fireEvent.click(screen.getByTestId('video-preview-main'));
    expect(screen.getByTestId('video-preview')).toBeDefined();
    act(() => useVideoStore.setState({ jobs: [{ ...done, status: 'pending', progress: 0, blob: undefined }] }));
    expect(screen.queryByTestId('video-preview')).toBeNull();
    act(() => useVideoStore.setState({ jobs: [done] }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' }).at(-1)!);
    expect(useVideoStore.getState().jobs).toEqual([]);
    expect(useVideoStore.getState().open).toBe(false);
  });
});
