import { useEffect } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { t } from '@/i18n';
import { useAppStore } from '@/store/useAppStore';
import {
  BpmnModelerProvider,
  useBpmnModeler,
  type CanvasActions,
} from '@/features/bpmn/BpmnModelerContext';
import { TopBar } from './TopBar';

afterEach(() => {
  cleanup();
  useAppStore.setState({ assistantBusy: false, propertiesPanelCollapsed: true });
});

// Stands in for the canvas, which registers the file actions.
function Registered({ actions }: { actions: CanvasActions }) {
  const { setCanvasActions } = useBpmnModeler();
  useEffect(() => {
    setCanvasActions(actions);
  }, [setCanvasActions, actions]);
  return null;
}

function mount(overrides: Partial<CanvasActions> = {}) {
  const actions: CanvasActions = {
    openImport: vi.fn(),
    exportBpmn: vi.fn().mockResolvedValue(undefined),
    exportSvg: vi.fn().mockResolvedValue(undefined),
    exportPng: vi.fn().mockResolvedValue(undefined),
    requestReset: vi.fn(),
    ...overrides,
  };
  const props = {
    diagramName: 'Untitled diagram',
    feedbackEnabled: true,
    onOpenDiagrams: vi.fn(),
    onOpenSettings: vi.fn(),
    onOpenFeedback: vi.fn(),
  };
  render(
    <BpmnModelerProvider>
      <Registered actions={actions} />
      <TopBar {...props} />
    </BpmnModelerProvider>,
  );
  return { actions, props };
}

describe('TopBar', () => {
  it('opens the Export menu and runs the chosen format', () => {
    const { actions } = mount();
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: t('topbar.export') }));
    fireEvent.click(screen.getByRole('menuitem', { name: t('canvas.exportSvg') }));

    expect(actions.exportSvg).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes the Export menu on Escape', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: t('topbar.export') }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('locks Import while the assistant works', () => {
    useAppStore.setState({ assistantBusy: true });
    const { actions } = mount();
    const button = screen.getByRole('button', { name: t('canvas.import') });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(actions.openImport).not.toHaveBeenCalled();
  });

  it('toggles the properties panel and names the next action', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: t('canvas.showPropertiesPanel') }));
    expect(useAppStore.getState().propertiesPanelCollapsed).toBe(false);
    expect(screen.getByRole('button', { name: t('canvas.hidePropertiesPanel') })).toBeTruthy();
  });

  it('reports whether the properties panel is open on its toggle', () => {
    mount();
    const toggle = screen.getByRole('button', { name: t('canvas.showPropertiesPanel') });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: t('canvas.hidePropertiesPanel') }).getAttribute('aria-pressed')).toBe('true');
  });

  it('hides Feedback without a form link', () => {
    render(
      <BpmnModelerProvider>
        <TopBar
          diagramName="A"
          feedbackEnabled={false}
          onOpenDiagrams={() => {}}
          onOpenSettings={() => {}}
          onOpenFeedback={() => {}}
        />
      </BpmnModelerProvider>,
    );
    expect(screen.queryByRole('button', { name: t('feedback.open') })).toBeNull();
  });
});
