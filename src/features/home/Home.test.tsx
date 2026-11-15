import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Home } from './Home';
import { createDiagram, listDiagrams, getActiveDiagramId } from '@/lib/workspace';
import * as route from '@/lib/route';

vi.mock('@/features/cloud/cloudRuntime', () => ({ getCloud: () => null }));

beforeEach(() => {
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
});
