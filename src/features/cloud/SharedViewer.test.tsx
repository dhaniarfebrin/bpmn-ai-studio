import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { SharedViewer } from './SharedViewer';
import * as view from '@/lib/cloud/sharedView';

vi.mock('@/lib/cloud/config', () => ({ getApiUrl: () => 'https://api.test' }));
const TOKEN = 'AAAAAAAAAAAAAAAAAAAAAA';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('SharedViewer', () => {
  it.each([
    ['notFound', 'This link does not work'],
    ['invalid', 'This diagram cannot be shown'],
    ['rateLimited', 'Too many requests'],
    ['network', 'Cannot reach the server'],
  ] as const)('shows a clear error for %s', async (kind, title) => {
    vi.spyOn(view, 'loadSharedView').mockResolvedValue({ kind });
    render(<SharedViewer token={TOKEN} />);
    await waitFor(() => expect(screen.getByTestId('shared-error').textContent).toContain(title));
    expect(screen.queryByTestId('shared-canvas')).toBeNull();
    expect(localStorage.length).toBe(0);
  });
});
