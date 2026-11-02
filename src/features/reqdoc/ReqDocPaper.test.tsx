import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/store/useAppStore';
import { build } from '@/lib/reqdoc/build';
import { composeDoc, withOverride } from '@/lib/reqdoc/compose';
import { richLeaveInput } from '@/lib/reqdoc/fixtures';
import type { DocModel } from '@/lib/reqdoc/model';
import { emptyReqdoc } from '@/lib/reqdoc/reqdocRecord';
import { ReqDocPaper, type SectionActions } from './ReqDocPaper';

beforeEach(() => useAppStore.setState({ locale: 'en' }));
afterEach(cleanup);

const doc = (template: 'prd' | 'srs' = 'srs', lang: 'en' | 'id' = 'en'): DocModel => {
  const i = richLeaveInput();
  return build(i.graph, i.forms, i.dmn, i.issues, lang, template, undefined, { date: '2026-11-02' })
    .doc;
};

const actions = (over: Partial<SectionActions> = {}): SectionActions => ({
  editing: null,
  onEdit: vi.fn(),
  onCancel: vi.fn(),
  onSave: vi.fn(),
  onReset: vi.fn(),
  onKeep: vi.fn(),
  ...over,
});

describe('ReqDocPaper', () => {
  it('draws the cover and the numbered sections in the document language', () => {
    render(<ReqDocPaper doc={doc('srs', 'id')} diagramSrc={null} actions={actions()} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain(
      'Leave request: spesifikasi kebutuhan perangkat lunak'
    );
    const first = screen.getByTestId('rd-section-introduction');
    expect(within(first).getByRole('heading', { level: 2 }).textContent).toContain(
      '1. Pendahuluan'
    );
    expect(screen.queryByTestId('rd-section-info')).toBeNull();
  });

  it('leaves out a switched-off section', () => {
    const built = doc();
    const out = composeDoc(built, { ...emptyReqdoc(), sections: { nfr: { enabled: false } } });
    render(<ReqDocPaper doc={out} diagramSrc={null} actions={actions()} />);
    expect(screen.queryByTestId('rd-section-nfr')).toBeNull();
    expect(screen.getByTestId('rd-section-functional')).not.toBeNull();
  });

  it('flags the lines and rows that are to confirm, and prints ids as code', () => {
    render(<ReqDocPaper doc={doc()} diagramSrc={null} actions={actions()} />);
    const nfr = screen.getByTestId('rd-section-nfr');
    expect(within(nfr).getAllByText('to confirm')).toHaveLength(9);
    const trace = screen.getByTestId('rd-section-traceability');
    expect(within(trace).getAllByText('t_form')[0].tagName).toBe('CODE');
    expect(
      within(trace)
        .getAllByRole('columnheader')
        .map((h) => h.textContent)
    ).toEqual(['Requirement', 'Element', 'Type', 'Lane', 'Element id']);
    // A screen table sits in the interfaces section; its field lines are not repeated as text.
    const interfaces = screen.getByTestId('rd-section-interfaces');
    expect(within(interfaces).getAllByRole('table')).toHaveLength(3);
    expect(within(interfaces).queryByText(/^Employee name: Short text/)).toBeNull();
  });

  it('shows an edited section as the user wrote it, with an Edited chip and no Outdated mark', () => {
    const built = doc();
    const rules = built.sections.find((s) => s.id === 'rules')!;
    const out = composeDoc(
      built,
      withOverride(emptyReqdoc(), 'rules', 'First.\n- one\n- two', rules.hash)
    );
    render(<ReqDocPaper doc={out} diagramSrc={null} actions={actions()} />);
    const section = screen.getByTestId('rd-section-rules');
    expect(within(section).getByText('First.')).not.toBeNull();
    expect(
      within(section)
        .getAllByRole('listitem')
        .map((l) => l.textContent)
    ).toEqual(['one', 'two']);
    expect(screen.getByTestId('rd-edited-rules')).not.toBeNull();
    expect(screen.queryByTestId('rd-outdated-rules')).toBeNull();
  });

  it('marks an outdated edit and offers Keep and Reset', () => {
    const act = actions();
    const out = composeDoc(doc(), withOverride(emptyReqdoc(), 'rules', 'Mine.', 'old-hash'));
    render(<ReqDocPaper doc={out} diagramSrc={null} actions={act} />);
    expect(screen.getByTestId('rd-outdated-rules')).not.toBeNull();
    fireEvent.click(screen.getByTestId('rd-keep-rules'));
    expect(act.onKeep).toHaveBeenCalledWith(expect.objectContaining({ id: 'rules' }));
    fireEvent.click(screen.getByTestId('rd-reset-rules'));
    expect(act.onReset).toHaveBeenCalledWith('rules');
  });

  it('opens the editor from the pencil and saves the text against the section', () => {
    const act = actions();
    const { rerender } = render(<ReqDocPaper doc={doc()} diagramSrc={null} actions={act} />);
    fireEvent.click(screen.getByTestId('rd-edit-rules'));
    expect(act.onEdit).toHaveBeenCalledWith('rules');
    rerender(<ReqDocPaper doc={doc()} diagramSrc={null} actions={{ ...act, editing: 'rules' }} />);
    const box = screen.getByTestId('rd-editor-rules') as HTMLTextAreaElement;
    expect(box.value).toContain('- BR-01 Decision');
    fireEvent.change(box, { target: { value: 'Rewritten.' } });
    fireEvent.click(screen.getByTestId('rd-save-rules'));
    expect(act.onSave).toHaveBeenCalledWith(expect.objectContaining({ id: 'rules' }), 'Rewritten.');
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(act.onCancel).toHaveBeenCalled();
  });

  it('draws the diagram picture in its section', () => {
    render(<ReqDocPaper doc={doc()} diagramSrc="blob:picture" actions={actions()} />);
    const img = within(screen.getByTestId('rd-section-diagram')).getByRole('presentation', {
      hidden: true,
    });
    expect(img.getAttribute('src')).toBe('blob:picture');
  });

  it('the printed copy has no controls and no test ids', () => {
    const { container } = render(<ReqDocPaper doc={doc()} diagramSrc={null} />);
    expect(container.querySelector('button')).toBeNull();
    expect(container.querySelector('[data-testid]')).toBeNull();
    expect(container.querySelectorAll('section.rd-section').length).toBeGreaterThan(5);
  });
});
