import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Home } from './Home';
import { applyRemoteDiagram, createDiagram, listDiagrams, getActiveDiagramId } from '@/lib/workspace';
import * as route from '@/lib/route';
import { getTemplate } from '@/features/chat/templates';
import valid from '../../../e2e/fixtures/coverage-valid.bpmn?raw';

const fakes = vi.hoisted(() => ({ cloud: null as unknown, rev: 0 }));
vi.mock('@/features/cloud/cloudRuntime', () => ({ getCloud: () => fakes.cloud }));
vi.mock('@/lib/cloud/syncState', () => ({
  readDiagramSync: () => (fakes.rev === 0 ? null : { cloudId: 'cloud-1', rev: fakes.rev, dirty: false }),
}));

const fakeCloud = () => ({
  auth: { signOut: async () => {} },
  api: { createShare: async () => null, revokeShare: async () => {} },
  engine: { subscribe: () => () => {}, getStatus: () => null, start: () => () => {} },
});

beforeEach(() => {
  fakes.cloud = null;
  fakes.rev = 0;
  localStorage.clear();
  vi.spyOn(route, 'openDiagram').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Home', () => {
  it('lists the diagrams', () => {
    createDiagram('Order flow');
    render(<Home />);
    expect(screen.getAllByTestId('diagram-card')).toHaveLength(2);
    expect(screen.getByText('Order flow')).toBeTruthy();
  });

  it('creates a diagram and opens it', () => {
    render(<Home />);
    fireEvent.change(screen.getByLabelText('New diagram name'), { target: { value: 'Refunds' } });
    fireEvent.click(screen.getByTestId('home-new'));
    const created = listDiagrams().find((d) => d.name === 'Refunds')!;
    expect(created).toBeTruthy();
    expect(route.openDiagram).toHaveBeenCalledWith(created.id);
    expect(getActiveDiagramId()).toBe(created.id);
  });

  it('opens a diagram from its card', () => {
    const d = createDiagram('Hiring');
    render(<Home />);
    fireEvent.click(screen.getByLabelText('Open Hiring'));
    expect(route.openDiagram).toHaveBeenCalledWith(d.id);
  });

  it('deletes only after a second click', () => {
    createDiagram('Old');
    render(<Home />);
    fireEvent.click(screen.getByLabelText('Delete Old'));
    expect(listDiagrams().some((d) => d.name === 'Old')).toBe(true);
    fireEvent.click(screen.getByLabelText('Confirm delete Old'));
    expect(listDiagrams().some((d) => d.name === 'Old')).toBe(false);
  });

  it('duplicates a diagram into a new card', () => {
    applyRemoteDiagram({ name: 'Leave', richGraph: getTemplate('leave-request', 'en') });
    render(<Home />);
    fireEvent.click(screen.getByLabelText('Duplicate Leave'));
    expect(listDiagrams().map((d) => d.name)).toContain('Leave (copy)');
    expect(screen.getByText('Leave (copy)')).toBeTruthy();
  });

  it('imports a BPMN file as a new card and reports it', async () => {
    render(<Home />);
    const file = new File([valid], 'Imported flow.bpmn', { type: 'text/xml' });
    fireEvent.change(screen.getByTestId('home-import-file'), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByTestId('home-notice').textContent).toContain('Imported 1 diagram'));
    expect(screen.getByText('Imported flow')).toBeTruthy();
  });

  it('shows an error for a file that cannot be imported', async () => {
    render(<Home />);
    const file = new File(['<nope'], 'bad.bpmn');
    fireEvent.change(screen.getByTestId('home-import-file'), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Import failed'));
  });

  it('disables Share until the diagram is on the server, then offers it', () => {
    fakes.cloud = fakeCloud();
    const { rerender } = render(<Home />);
    const unsynced = screen.getByLabelText('Share Untitled diagram') as HTMLButtonElement;
    expect(unsynced.disabled).toBe(true);
    expect(unsynced.title).toContain('Not on the server yet');
    fakes.rev = 1;
    rerender(<Home />);
    expect((screen.getByLabelText('Share Untitled diagram') as HTMLButtonElement).disabled).toBe(false);
  });
});
