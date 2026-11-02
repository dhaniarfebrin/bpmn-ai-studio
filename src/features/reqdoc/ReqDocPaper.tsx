import { useState, type ReactNode } from 'react';
import { Pencil, RotateCcw, TriangleAlert } from 'lucide-react';
import { isOutdated, sectionText } from '@/lib/reqdoc/compose';
import type { DocItem, DocModel, DocSection, DocTable, SectionId } from '@/lib/reqdoc/model';
import { fill, textTable, type TextKey } from '@/lib/reqdoc/templates/text';
import { useT } from '@/i18n';

/**
 * The document as a page: the cover, then each switched-on section with its lines and tables. The same
 * component draws the preview (with the edit controls) and the copy the browser prints (without).
 */

export interface SectionActions {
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

function ItemLine({ item, confirm }: { item: DocItem; confirm: string }) {
  return (
    <li
      data-req={item.reqId ? '' : undefined}
      data-confirm={item.status === 'confirm' ? '' : undefined}
    >
      {item.reqId && <span className="rd-id">{item.reqId}</span>}
      <span className="rd-text">{item.text}</span>
      {item.status === 'confirm' && <Flag label={confirm} />}
    </li>
  );
}

function Grid({ table, confirm }: { table: DocTable; confirm: string }) {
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
          {table.rows.map((row, r) => (
            <tr key={r} data-confirm={row.status === 'confirm' ? '' : undefined}>
              {table.head.map((_, col) => (
                <td key={col}>
                  {code.has(col) ? <code>{row.cells[col]}</code> : row.cells[col]}
                  {col === 0 && row.status === 'confirm' && <Flag label={confirm} />}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The lines of a section with its tables between them; the process flow is a numbered list. */
function Body({ section, confirm }: { section: DocSection; confirm: string }) {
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
  return (
    <div className="rd-tools">
      {section.override && (
        <span className="fl-chip ai" data-testid={`rd-edited-${section.id}`}>
          {t('reqdoc.chip.edited')}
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
          <button
            type="button"
            className="fl-btn"
            title={t('reqdoc.reset.title')}
            data-testid={`rd-reset-${section.id}`}
            onClick={() => actions.onReset(section.id)}
          >
            {t('reqdoc.reset')}
          </button>
        </>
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
            {editing && actions ? (
              <Editor section={section} actions={actions} />
            ) : section.override ? (
              <EditedText text={section.override.text} />
            ) : (
              <Body section={section} confirm={t['status.confirm']} />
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
  );
}
