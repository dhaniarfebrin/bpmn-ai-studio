import { createContext, useContext, useState, type ReactNode } from 'react';
import { Pencil, RotateCcw, Sparkles, TriangleAlert } from 'lucide-react';
import { isOutdated, sectionText } from '@/lib/reqdoc/compose';
import type {
  DocItem,
  DocModel,
  DocSection,
  DocStep,
  DocTable,
  SectionId,
} from '@/lib/reqdoc/model';
import type { FillTarget } from '@/lib/reqdoc/derive/notes';
import { fill, textTable, type TextKey } from '@/lib/reqdoc/templates/text';
import { useT } from '@/i18n';

/**
 * The document as a page: the cover, then each switched-on section with its lines and tables. The same
 * component draws the preview (with the edit controls) and the copy the browser prints (without).
 */

/** The AI narrative of the page: which sections the model may write, what it is doing, and its drafts. */
export interface AiActions {
  /** Sections the model may write in this template. */
  sections: ReadonlySet<SectionId>;
  running: ReadonlySet<SectionId>;
  failed: ReadonlySet<SectionId>;
  drafts: Partial<Record<SectionId, { items: DocItem[] }>>;
  onWrite: (id: SectionId) => void;
  onApply: (id: SectionId) => void;
  onDiscard: (id: SectionId) => void;
  onRemove: (id: SectionId) => void;
}

/** Lines the analyst can fill in place: an open question gets an answer, a checklist item a target value. */
export interface FillActions {
  target: (reqId: string | undefined) => FillTarget | null;
  /** The text stored for this target ('' when none). */
  value: (target: FillTarget) => string;
  onFill: (target: FillTarget, value: string) => void;
}

const FillContext = createContext<FillActions | null>(null);

export interface SectionActions {
  fill?: FillActions;
  ai?: AiActions;
  editing: SectionId | null;
  onEdit: (id: SectionId) => void;
  onCancel: () => void;
  onSave: (section: DocSection, text: string) => void;
  onReset: (id: SectionId) => void;
  onKeep: (section: DocSection) => void;
}

interface PaperProps {
  doc: DocModel;
  /** Object URL of the diagram picture, for the Diagram section. */
  diagramSrc: string | null;
  actions?: SectionActions;
}

function Flag({ label }: { label: string }) {
  return <span className="rd-flag">{label}</span>;
}

/** Marks a line the model wrote. The copy that prints leaves it out (see reqdoc.css). */
function AiMark() {
  const t = useT();
  return (
    <span className="fl-chip ai rd-aimark" title={t('reqdoc.ai.chip.title')}>
      {t('reqdoc.ai.chip')}
    </span>
  );
}

/** The input under a fillable line; saved when it loses focus or on Enter. Never in the printed copy. */
function FillInput({ target, fill }: { target: FillTarget; fill: FillActions }) {
  const t = useT();
  const stored = fill.value(target);
  const nfr = target.kind === 'nfr';
  return (
    <input
      key={stored}
      className="rd-fill"
      data-testid={nfr ? 'rd-nfr-value' : 'rd-answer'}
      aria-label={t(nfr ? 'reqdoc.nfr.label' : 'reqdoc.answer.label')}
      placeholder={t(nfr ? 'reqdoc.nfr.placeholder' : 'reqdoc.answer.placeholder')}
      defaultValue={stored}
      onBlur={(e) => e.target.value.trim() !== stored && fill.onFill(target, e.target.value)}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

function ItemLine({ item, confirm }: { item: DocItem; confirm: string }) {
  const fill = useContext(FillContext);
  const target = fill ? fill.target(item.reqId) : null;
  return (
    <li
      data-req={item.reqId ? '' : undefined}
      data-confirm={item.status === 'confirm' ? '' : undefined}
    >
      {item.reqId && <span className="rd-id">{item.reqId}</span>}
      <span className="rd-text">{item.text}</span>
      {item.origin === 'ai' && <AiMark />}
      {item.status === 'confirm' && <Flag label={confirm} />}
      {fill && target && <FillInput target={target} fill={fill} />}
    </li>
  );
}

/** Columns of the RACI table that the analyst fills, by role. */
const RACI_COLUMNS = { 3: 'a', 4: 'c', 5: 'i' } as const;

/** The input of one Accountable, Consulted or Informed cell; the text stays for the printed copy. */
function RaciInput({
  target,
  fill,
  label,
  text,
}: {
  target: FillTarget;
  fill: FillActions;
  label: string;
  text: string;
}) {
  const t = useT();
  const stored = fill.value(target);
  return (
    <>
      <span className="rd-raci-print">{text}</span>
      <input
        key={stored}
        className="rd-fill"
        data-testid="rd-raci-input"
        aria-label={label}
        placeholder={t('reqdoc.raci.placeholder')}
        defaultValue={stored}
        onBlur={(e) => e.target.value.trim() !== stored && fill.onFill(target, e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
    </>
  );
}

function Grid({ table, confirm }: { table: DocTable; confirm: string }) {
  const fill = useContext(FillContext);
  const code = new Set(table.code ?? []);
  return (
    <div className="rd-table-wrap">
      <table className="rd-table">
        <thead>
          <tr>
            {table.head.map((h, col) => (
              <th key={col}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, r) => {
            const found = fill ? fill.target(row.cells[0]) : null;
            const raci = found?.kind === 'raci' ? found : null;
            return (
              <tr key={r} data-confirm={row.status === 'confirm' ? '' : undefined}>
                {table.head.map((head, col) => {
                  const role = raci && fill ? RACI_COLUMNS[col as keyof typeof RACI_COLUMNS] : undefined;
                  return (
                    <td key={col}>
                      {raci && fill && role ? (
                        <RaciInput
                          target={{ ...raci, role }}
                          fill={fill}
                          label={head}
                          text={row.cells[col]}
                        />
                      ) : code.has(col) ? (
                        <code>{row.cells[col]}</code>
                      ) : (
                        row.cells[col]
                      )}
                      {col === 0 && row.status === 'confirm' && <Flag label={confirm} />}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The lines of a section with its tables between them; the process flow is a numbered list. */
function Body({
  section,
  confirm,
}: {
  section: { id?: string; items: DocItem[]; tables?: DocTable[] };
  confirm: string;
}) {
  const tables = section.tables ?? [];
  const blocks: ReactNode[] = [];
  let from = 0;
  const lines = (to: number) => {
    const slice = section.items.slice(from, to);
    if (slice.length === 0) return;
    const List = section.id === 'flow' ? 'ol' : 'ul';
    blocks.push(
      <List
        key={`l${from}`}
        className="rd-list"
        start={section.id === 'flow' ? from + 1 : undefined}
      >
        {slice.map((item, i) => (
          <ItemLine key={from + i} item={item} confirm={confirm} />
        ))}
      </List>
    );
    from = to;
  };
  const stops = [...new Set(tables.map((t) => t.after))].sort((a, b) => a - b);
  for (const stop of stops) {
    lines(stop);
    tables
      .filter((t) => t.after === stop)
      .forEach((table, i) =>
        blocks.push(<Grid key={`t${stop}-${i}`} table={table} confirm={confirm} />)
      );
  }
  lines(section.items.length);
  return <>{blocks}</>;
}

/** One card of the journey: the step, how it is reached, its lines and tables, and the ways on. */
function StepCard({
  step,
  t,
  confirm,
}: {
  step: DocStep;
  t: Record<TextKey, string>;
  confirm: string;
}) {
  const facts: [TextKey, string][] = [
    ['step.type', step.type],
    ['step.lane', step.lane ?? ''],
    ['step.from', step.via ?? ''],
    ['step.requirements', step.reqIds.join(', ')],
  ];
  return (
    <div
      className="rd-step"
      data-depth={step.depth}
      data-step={step.elementId || 'general'}
      style={{ marginLeft: `${Math.min(step.depth, 4) * 18}px` }}
    >
      <h3 className="rd-step-title">
        {step.elementId && <span className="rd-num">{step.number}.</span>} {step.title}
      </h3>
      <dl className="rd-step-facts">
        {facts
          .filter(([, value]) => value)
          .map(([key, value]) => (
            <div key={key}>
              <dt>{t[key]}</dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
      <Body section={step} confirm={confirm} />
      {step.next && step.next.length > 0 && (
        <ul className="rd-list rd-next">
          {step.next.map((line, i) => (
            <li key={i}>
              <span className="rd-text">{line}</span>
            </li>
          ))}
        </ul>
      )}
      {step.scenarios.length > 0 && (
        <p className="rd-step-refs">
          <strong>{t['step.scenarios']}:</strong> {step.scenarios.join(', ')}
        </p>
      )}
      {step.questions.length > 0 && (
        <p className="rd-step-refs">
          <strong>{t['step.questions']}:</strong> {step.questions.join(', ')}
        </p>
      )}
    </div>
  );
}

/** An edited section: blank lines split paragraphs, `- ` starts a bullet (as the Word export reads it). */
function EditedText({ text }: { text: string }) {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  const blocks: ReactNode[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (bullets.length > 0)
      blocks.push(
        <ul key={`u${blocks.length}`} className="rd-list">
          {bullets.map((b, i) => (
            <li key={i}>
              <span className="rd-text">{b}</span>
            </li>
          ))}
        </ul>
      );
    bullets = [];
  };
  for (const line of lines) {
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    if (bullet) bullets.push(bullet[1]);
    else {
      flush();
      blocks.push(
        <p key={`p${blocks.length}`} className="rd-para">
          {line.trim()}
        </p>
      );
    }
  }
  flush();
  return <>{blocks}</>;
}

function Editor({ section, actions }: { section: DocSection; actions: SectionActions }) {
  const t = useT();
  const [text, setText] = useState(section.override?.text ?? sectionText(section));
  return (
    <div className="rd-editor-box">
      <textarea
        className="rd-editor"
        value={text}
        autoFocus
        rows={Math.min(18, Math.max(5, text.split('\n').length + 1))}
        aria-label={t('reqdoc.editor.label')}
        data-testid={`rd-editor-${section.id}`}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.stopPropagation();
          actions.onCancel();
        }}
      />
      <p className="rd-editor-hint">{t('reqdoc.editor.hint')}</p>
      <div className="rd-editor-actions">
        <button
          type="button"
          className="fl-btn accent"
          data-testid={`rd-save-${section.id}`}
          onClick={() => actions.onSave(section, text)}
        >
          {t('reqdoc.editor.save')}
        </button>
        <button type="button" className="fl-btn" onClick={actions.onCancel}>
          {t('common.cancel')}
        </button>
        {section.override && (
          <button
            type="button"
            className="fl-btn rd-editor-reset"
            data-testid={`rd-reset-${section.id}`}
            onClick={() => actions.onReset(section.id)}
          >
            <RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" />
            {t('reqdoc.reset')}
          </button>
        )}
      </div>
    </div>
  );
}

/** Under a section's heading: the model is writing it, or returned nothing usable for it. */
function AiNotes({ id, ai }: { id: SectionId; ai: AiActions }) {
  const t = useT();
  if (ai.running.has(id))
    return (
      <p className="rd-ai-note" role="status" data-testid={`rd-ai-running-${id}`}>
        {t('reqdoc.ai.writing.section')}
      </p>
    );
  if (ai.failed.has(id))
    return (
      <p className="rd-ai-note" data-testid={`rd-ai-failed-${id}`}>
        {t('reqdoc.ai.failed')}
      </p>
    );
  return null;
}

/** What the model wrote for a section, waiting for Apply or Discard. Nothing here is in the document yet. */
function Draft({
  section,
  items,
  confirm,
  ai,
}: {
  section: DocSection;
  items: DocItem[];
  confirm: string;
  ai: AiActions;
}) {
  const t = useT();
  return (
    <div
      className="rd-draft"
      role="group"
      aria-label={t('reqdoc.ai.draft')}
      data-testid={`rd-draft-${section.id}`}
    >
      <div className="rd-draft-head">
        <AiMark />
        <strong>{t('reqdoc.ai.draft')}</strong>
        <span className="rd-draft-hint">
          {section.override ? t('reqdoc.ai.replacesEdit') : t('reqdoc.ai.draft.hint')}
        </span>
      </div>
      <ul className="rd-list">
        {items.map((item, i) => (
          <ItemLine key={i} item={item} confirm={confirm} />
        ))}
      </ul>
      <div className="rd-editor-actions">
        <button
          type="button"
          className="fl-btn accent"
          data-testid={`rd-apply-${section.id}`}
          onClick={() => ai.onApply(section.id)}
        >
          {t('reqdoc.ai.apply')}
        </button>
        <button
          type="button"
          className="fl-btn"
          data-testid={`rd-discard-${section.id}`}
          onClick={() => ai.onDiscard(section.id)}
        >
          {t('reqdoc.ai.discard')}
        </button>
      </div>
    </div>
  );
}

function Tools({
  section,
  title,
  actions,
}: {
  section: DocSection;
  title: string;
  actions: SectionActions;
}) {
  const t = useT();
  const outdated = isOutdated(section);
  const ai = actions.ai;
  const mayWrite = !!ai?.sections.has(section.id);
  const hasAi = !!section.ai && !section.override;
  const writing = !!ai && ai.running.size > 0;
  return (
    <div className="rd-tools">
      {section.override && (
        <span className="fl-chip ai" data-testid={`rd-edited-${section.id}`}>
          {t('reqdoc.chip.edited')}
        </span>
      )}
      {hasAi && (
        <span
          className="fl-chip ai"
          title={t('reqdoc.ai.chip.title')}
          data-testid={`rd-ai-${section.id}`}
        >
          <Sparkles size={13} strokeWidth={1.75} aria-hidden="true" />
          {t('reqdoc.ai.chip')}
        </span>
      )}
      {outdated && (
        <>
          <span className="fl-chip warn" data-testid={`rd-outdated-${section.id}`}>
            <TriangleAlert size={13} strokeWidth={1.75} aria-hidden="true" />
            {t('reqdoc.chip.outdated')}
          </span>
          <button
            type="button"
            className="fl-btn"
            title={t('reqdoc.keep.title')}
            data-testid={`rd-keep-${section.id}`}
            onClick={() => actions.onKeep(section)}
          >
            {t('reqdoc.keep')}
          </button>
          {section.override && (
            <button
              type="button"
              className="fl-btn"
              title={t('reqdoc.reset.title')}
              data-testid={`rd-reset-${section.id}`}
              onClick={() => actions.onReset(section.id)}
            >
              {t('reqdoc.reset')}
            </button>
          )}
        </>
      )}
      {ai && hasAi && (
        <button
          type="button"
          className="fl-btn"
          title={t('reqdoc.ai.remove.title')}
          data-testid={`rd-ai-remove-${section.id}`}
          onClick={() => ai.onRemove(section.id)}
        >
          {t('reqdoc.ai.remove')}
        </button>
      )}
      {ai && mayWrite && (
        <button
          type="button"
          className="fl-btn"
          disabled={writing}
          title={t('reqdoc.ai.regen.title')}
          data-testid={`rd-regen-${section.id}`}
          onClick={() => ai.onWrite(section.id)}
        >
          <Sparkles size={13} strokeWidth={1.75} aria-hidden="true" />
          {hasAi || ai.drafts[section.id] ? t('reqdoc.ai.regen') : t('reqdoc.ai')}
        </button>
      )}
      {actions.editing !== section.id && (
        <button
          type="button"
          className="fl-btn icon rd-edit"
          aria-label={t('reqdoc.edit', { section: title })}
          title={t('reqdoc.edit.title')}
          data-testid={`rd-edit-${section.id}`}
          onClick={() => actions.onEdit(section.id)}
        >
          <Pencil size={15} strokeWidth={1.75} />
        </button>
      )}
    </div>
  );
}

function Cover({ doc, t }: { doc: DocModel; t: Record<TextKey, string> }) {
  const { meta } = doc;
  const fields: [TextKey, string][] = [
    ['meta.version', meta.version],
    ['meta.date', meta.date],
    ['meta.author', meta.author],
    ['meta.client', meta.client],
    ['meta.status', meta.status || t['meta.statusDraft']],
  ];
  const approval = [
    t['meta.approvalName'],
    t['meta.approvalRole'],
    t['meta.approvalDate'],
    t['meta.approvalSignature'],
  ];
  return (
    <header className="rd-cover">
      <h1 className="rd-title">{meta.title}</h1>
      <dl className="rd-meta">
        {fields.map(([key, value]) => (
          <div key={key}>
            <dt>{t[key]}</dt>
            <dd>{value.trim() || <span className="rd-unset">{t['status.notSet']}</span>}</dd>
          </div>
        ))}
      </dl>
      {meta.sourceUpdatedAt && (
        <p className="rd-generated">
          {fill(t['meta.generatedFrom'], { date: meta.sourceUpdatedAt })}
        </p>
      )}
      <h2 className="rd-approvals-title">{t['meta.approvals']}</h2>
      <table className="rd-table rd-approvals">
        <thead>
          <tr>
            {approval.map((a) => (
              <th key={a}>{a}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[0, 1, 2].map((r) => (
            <tr key={r}>
              {approval.map((a) => (
                <td key={a} />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </header>
  );
}

export function ReqDocPaper({ doc, diagramSrc, actions }: PaperProps) {
  const t = textTable(doc.lang);
  const body = doc.sections.filter((s) => s.enabled && s.id !== 'info');
  return (
    <FillContext.Provider value={actions?.fill ?? null}>
    <article className="rd-doc" lang={doc.lang} data-template={doc.template}>
      <Cover doc={doc} t={t} />
      {body.map((section, index) => {
        const title = t[section.titleKey as TextKey] ?? section.titleKey;
        const editing = actions?.editing === section.id;
        return (
          <section
            key={section.id}
            className="rd-section"
            data-section={actions ? section.id : undefined}
            data-testid={actions ? `rd-section-${section.id}` : undefined}
            data-outdated={isOutdated(section) ? '' : undefined}
          >
            <div className="rd-head">
              <h2>
                <span className="rd-num">{index + 1}.</span> {title}
              </h2>
              {actions && <Tools section={section} title={title} actions={actions} />}
            </div>
            {actions?.ai && <AiNotes id={section.id} ai={actions.ai} />}
            {actions?.ai?.drafts[section.id] && (
              <Draft
                section={section}
                items={actions.ai.drafts[section.id]!.items}
                confirm={t['status.confirm']}
                ai={actions.ai}
              />
            )}
            {editing && actions ? (
              <Editor section={section} actions={actions} />
            ) : section.override ? (
              <EditedText text={section.override.text} />
            ) : (
              <>
                <Body section={section} confirm={t['status.confirm']} />
                {section.steps?.map((step) => (
                  <StepCard
                    key={`${step.number}-${step.elementId}`}
                    step={step}
                    t={t}
                    confirm={t['status.confirm']}
                  />
                ))}
              </>
            )}
            {section.id === 'diagram' && diagramSrc && !editing && (
              <figure className="rd-figure">
                <img src={diagramSrc} alt="" />
              </figure>
            )}
          </section>
        );
      })}
    </article>
    </FillContext.Provider>
  );
}
