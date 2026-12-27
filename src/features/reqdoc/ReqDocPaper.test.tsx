import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/store/useAppStore';
import { build } from '@/lib/reqdoc/build';
import { composeDoc, withAi, withOverride } from '@/lib/reqdoc/compose';
import { richLeaveInput } from '@/lib/reqdoc/fixtures';
import type { DocModel } from '@/lib/reqdoc/model';
import { emptyReqdoc } from '@/lib/reqdoc/reqdocRecord';
import { ReqDocPaper, type AiActions, type SectionActions } from './ReqDocPaper';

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
    expect(screen.getByTestId('rd-section-journey')).not.toBeNull();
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
    // A screen table sits in the card of its user task; its field lines are not repeated as text.
    const journey = screen.getByTestId('rd-section-journey');
    const card = journey.querySelector('[data-step="t_form"]') as HTMLElement;
    expect(within(card).getByRole('heading', { level: 3 }).textContent).toContain(
      'Fill in leave form'
    );
    expect(within(card).getByText('user task')).not.toBeNull();
    expect(within(card).getAllByRole('table')).toHaveLength(1);
    expect(within(card).getByText('FR-01')).not.toBeNull();
    expect(within(card).queryByText(/^Employee name: Short text/)).toBeNull();
    expect(within(journey).getAllByRole('table')).toHaveLength(4);
  });

  it('draws no journey cards in the PRD', () => {
    render(<ReqDocPaper doc={doc('prd')} diagramSrc={null} />);
    expect(document.querySelector('[data-step]')).toBeNull();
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
    fireEvent.click(screen.getByTestId('rd-edit-journey'));
    expect(act.onEdit).toHaveBeenCalledWith('journey');
    rerender(<ReqDocPaper doc={doc()} diagramSrc={null} actions={{ ...act, editing: 'journey' }} />);
    const box = screen.getByTestId('rd-editor-journey') as HTMLTextAreaElement;
    expect(box.value).toContain('- BR-01 Decision');
    fireEvent.change(box, { target: { value: 'Rewritten.' } });
    fireEvent.click(screen.getByTestId('rd-save-journey'));
    expect(act.onSave).toHaveBeenCalledWith(expect.objectContaining({ id: 'journey' }), 'Rewritten.');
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

  describe('AI narrative', () => {
    const ai = (over: Partial<AiActions> = {}): AiActions => ({
      sections: new Set(['summary', 'goals']),
      running: new Set(),
      failed: new Set(),
      drafts: {},
      onWrite: vi.fn(),
      onApply: vi.fn(),
      onDiscard: vi.fn(),
      onRemove: vi.fn(),
      ...over,
    });
    const text = { text: 'A goal.', refs: [], status: 'confirm' as const, origin: 'ai' as const };

    it('offers Write with AI on a section the model may write, and nothing on the others', () => {
      const a = ai();
      render(<ReqDocPaper doc={doc('prd')} diagramSrc={null} actions={actions({ ai: a })} />);
      fireEvent.click(screen.getByTestId('rd-regen-goals'));
      expect(a.onWrite).toHaveBeenCalledWith('goals');
      expect(screen.getByTestId('rd-regen-goals').textContent).toContain('Write with AI');
      expect(screen.queryByTestId('rd-regen-users')).toBeNull();
    });

    it('shows a draft apart from the text with Apply and Discard, and marks the AI line', () => {
      const a = ai({ drafts: { goals: { items: [text] } } });
      render(<ReqDocPaper doc={doc('prd')} diagramSrc={null} actions={actions({ ai: a })} />);
      const draft = screen.getByTestId('rd-draft-goals');
      expect(within(draft).getByText('A goal.')).not.toBeNull();
      expect(draft.querySelector('.rd-aimark')).not.toBeNull();
      fireEvent.click(screen.getByTestId('rd-apply-goals'));
      expect(a.onApply).toHaveBeenCalledWith('goals');
      fireEvent.click(screen.getByTestId('rd-discard-goals'));
      expect(a.onDiscard).toHaveBeenCalledWith('goals');
    });

    it('marks applied AI lines, offers Regenerate and Remove, and flags them outdated', () => {
      const a = ai();
      const out = composeDoc(doc('prd'), withAi(emptyReqdoc(), 'goals', [text], 'old'), 'new');
      render(<ReqDocPaper doc={out} diagramSrc={null} actions={actions({ ai: a })} />);
      expect(screen.getByTestId('rd-section-goals').querySelector('.rd-aimark')).not.toBeNull();
      expect(screen.getByTestId('rd-ai-goals')).not.toBeNull();
      expect(screen.getByTestId('rd-outdated-goals')).not.toBeNull();
      expect(screen.getByTestId('rd-regen-goals').textContent).toContain('Regenerate');
      fireEvent.click(screen.getByTestId('rd-ai-remove-goals'));
      expect(a.onRemove).toHaveBeenCalledWith('goals');
    });

    it('says a section is being written, or came back empty', () => {
      const a = ai({ running: new Set(['goals']), failed: new Set(['summary']) });
      render(<ReqDocPaper doc={doc('prd')} diagramSrc={null} actions={actions({ ai: a })} />);
      expect(screen.getByTestId('rd-ai-running-goals')).not.toBeNull();
      expect(screen.getByTestId('rd-ai-failed-summary')).not.toBeNull();
      expect((screen.getByTestId('rd-regen-goals') as HTMLButtonElement).disabled).toBe(true);
    });

    it('the printed copy shows the text without test ids', () => {
      const out = composeDoc(doc('prd'), withAi(emptyReqdoc(), 'goals', [text], 'd'), 'd');
      const { container } = render(<ReqDocPaper doc={out} diagramSrc={null} />);
      expect(container.textContent).toContain('A goal.');
      expect(container.querySelector('[data-testid]')).toBeNull();
    });
  });
});

describe('ReqDocPaper: RACI inputs', () => {
  it('shows A/C/I inputs in the RACI table and reports a fill', () => {
    const built = doc('srs');
    const raci = built.sections.find((s) => s.id === 'raci')!;
    const taskId = raci.tables![0].rows[0].refs![0];
    const onFill = vi.fn();
    render(
      <ReqDocPaper
        doc={built}
        diagramSrc={null}
        actions={actions({
          fill: {
            target: (reqId) =>
              reqId === raci.tables![0].rows[0].cells[0]
                ? { kind: 'raci', elementId: taskId }
                : null,
            value: () => '',
            onFill,
          },
        })}
      />
    );
    const inputs = screen.getAllByTestId('rd-raci-input') as HTMLInputElement[];
    expect(inputs).toHaveLength(3);
    fireEvent.change(inputs[0], { target: { value: 'Manager' } });
    fireEvent.blur(inputs[0]);
    expect(onFill).toHaveBeenCalledWith({ kind: 'raci', elementId: taskId, role: 'a' }, 'Manager');
  });
});
