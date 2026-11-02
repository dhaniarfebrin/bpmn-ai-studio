import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, FileDown, FileText, Printer, TriangleAlert } from 'lucide-react';
import { useBpmnModeler } from '@/features/bpmn/BpmnModelerContext';
import { useDmnStore } from '@/features/dmn/dmnStore';
import { useFormsStore } from '@/features/forms/formsStore';
import { build } from '@/lib/reqdoc/build';
import {
  composeDoc,
  metaOptions,
  readiness,
  sameRegistry,
  withEnabled,
  withKeptOverride,
  withMeta,
  withOverride,
  withoutOverride,
} from '@/lib/reqdoc/compose';
import type { ReqDocInput } from '@/lib/reqdoc/digest';
import type { DocLang, DocSection, DocTemplate, SectionId } from '@/lib/reqdoc/model';
import { textTable, type TextKey } from '@/lib/reqdoc/templates/text';
import { templateSections } from '@/lib/reqdoc/templates';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/i18n';
import { readDiagramSvg } from './diagramSvg';
import { ReqDocPaper, type SectionActions } from './ReqDocPaper';
import { downloadDocx, downloadMarkdown } from './reqdocExport';
import { assembleInput } from './reqdocInput';
import { useReqdocStore } from './reqdocStore';
import './reqdoc.css';

function Pill({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className="fl-pill" role={label ? 'group' : undefined} aria-label={label}>
      {children}
    </div>
  );
}

const isEditable = (el: HTMLElement | null) =>
  !!el && (el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName));

const COVER_FIELDS = ['title', 'client', 'author', 'version', 'status'] as const;

/** A cover field: typed freely, stored when the box loses focus or Enter is pressed. */
function CoverField({
  name,
  label,
  value,
  placeholder,
  onCommit,
}: {
  name: (typeof COVER_FIELDS)[number];
  label: string;
  value: string;
  placeholder: string;
  onCommit: (value: string) => void;
}) {
  const [text, setText] = useState(value);
  const commit = () => text !== value && onCommit(text);
  return (
    <label className="rd-field">
      <span className="fl-overline">{label}</span>
      <input
        className="fl-input rd-input"
        value={text}
        placeholder={placeholder}
        data-testid={`rd-field-${name}`}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => event.key === 'Enter' && (event.target as HTMLInputElement).blur()}
      />
    </label>
  );
}

/**
 * The requirements-document workspace: a second mode on the same canvas, like the form workspace. The diagram
 * yields, the top bar hides, the Assistant folds to its pill; the rail on the left holds the cover fields and
 * the section switches, the page in the middle is the document, and the strip under it says what is still open.
 */
export default function ReqDocWorkspace() {
  const t = useT();
  const close = useReqdocStore((s) => s.closeWorkspace);
  const state = useReqdocStore((s) => s.state);
  const saveFailed = useReqdocStore((s) => s.saveFailed);
  const graph = useAppStore((s) => s.richGraph);
  const locale = useAppStore((s) => s.locale);
  const engine = useAppStore((s) => s.engineReadiness.issues);
  const forms = useFormsStore((s) => s.forms);
  const dmnXml = useDmnStore((s) => s.xml);
  const { getModeler } = useBpmnModeler();
  const rootRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);

  const template: DocTemplate = state.meta.template ?? 'prd';
  const lang: DocLang = state.meta.lang ?? locale;
  const change = useReqdocStore.getState().change;

  // The diagram yields: the top bar hides while the workspace has its own clusters. Focus comes back on close.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    document.documentElement.dataset.reqdocMode = 'true';
    rootRef.current?.focus();
    return () => {
      delete document.documentElement.dataset.reqdocMode;
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role="dialog"]'))
        return;
      if (isEditable(e.target as HTMLElement | null)) return;
      close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close]);

  // The rail takes the Assistant's slot: it folds to its pill while the workspace is open and returns after.
  const assistantFolded = useRef(false);
  useEffect(() => {
    const app = useAppStore.getState();
    if (!app.assistantSheetCollapsed && window.innerWidth >= 1024) {
      assistantFolded.current = true;
      app.setAssistantSheetCollapsed(true);
    }
    return () => {
      if (assistantFolded.current && useAppStore.getState().assistantSheetCollapsed)
        useAppStore.getState().setAssistantSheetCollapsed(false);
    };
  }, []);

  // What the document is made from: forms, decisions and the check results load here, off the main page.
  const [input, setInput] = useState<ReqDocInput | null>(null);
  useEffect(() => {
    if (!graph) return;
    let current = true;
    void assembleInput(graph, forms, lang, engine).then((next) => current && setInput(next));
    return () => {
      current = false;
    };
  }, [graph, forms, lang, engine, dmnXml]);

  const built = useMemo(
    () =>
      input
        ? build(input.graph, input.forms, input.dmn, input.issues, lang, template, state.registry, {
            meta: metaOptions(state.meta),
          })
        : null,
    [input, lang, template, state.registry, state.meta]
  );

  // New requirement numbers are stored as soon as they exist, so a printed id keeps its meaning.
  useEffect(() => {
    if (built && !sameRegistry(built.registry, state.registry))
      change((s) => ({ ...s, registry: built.registry }));
  }, [built, state.registry, change]);

  const doc = useMemo(() => (built ? composeDoc(built.doc, state) : null), [built, state]);
  const ready = useMemo(() => (doc ? readiness(doc) : null), [doc]);

  // The picture of the diagram: read from the canvas, shown through an object URL, kept as text for Word.
  const [svg, setSvg] = useState<string | null>(null);
  const updatedAt = graph?.meta.updatedAt;
  useEffect(() => {
    let current = true;
    void readDiagramSvg(getModeler()).then((next) => current && setSvg(next));
    return () => {
      current = false;
    };
  }, [getModeler, updatedAt]);
  const diagramSrc = useMemo(
    () => (svg ? URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })) : null),
    [svg]
  );
  useEffect(() => () => (diagramSrc ? URL.revokeObjectURL(diagramSrc) : undefined), [diagramSrc]);

  const [editing, setEditing] = useState<SectionId | null>(null);
  const actions: SectionActions = {
    editing,
    onEdit: setEditing,
    onCancel: () => setEditing(null),
    onSave: (section, text) => {
      change((s) => withOverride(s, section.id, text, section.hash));
      setEditing(null);
    },
    onReset: (id) => {
      change((s) => withoutOverride(s, id));
      setEditing(null);
    },
    onKeep: (section) => change((s) => withKeptOverride(s, section)),
  };

  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const exportDocx = async () => {
    if (!doc || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await downloadDocx(doc, svg);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const goTo = (id: SectionId) =>
    paperRef.current
      ?.querySelector(`[data-section="${id}"]`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const words = textTable(lang);
  const sectionTitle = (section: DocSection) =>
    words[section.titleKey as TextKey] ?? section.titleKey;
  const defaults = new Map(templateSections(template).map((s) => [s.id, s.enabled]));
  const confirmOf = (section: DocSection) =>
    section.override
      ? 0
      : section.items.filter((i) => i.status === 'confirm').length +
        (section.tables ?? []).reduce(
          (n, tb) => n + tb.rows.filter((r) => r.status === 'confirm').length,
          0
        );

  return (
    <div
      className="rd-root"
      ref={rootRef}
      tabIndex={-1}
      role="region"
      aria-label={t('reqdoc.region')}
      data-testid="reqdoc-workspace"
    >
      <div className="rd-tl">
        <Pill>
          <button
            type="button"
            className="fl-btn"
            onClick={close}
            title={t('reqdoc.backTitle')}
            data-testid="rd-back"
          >
            <ArrowLeft size={16} strokeWidth={1.75} />
            {t('reqdoc.back')}
          </button>
          <div className="fl-sep" aria-hidden="true" />
          <div className="fl-seg rd-seg" role="group" aria-label={t('reqdoc.template')}>
            {(['prd', 'srs'] as const).map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={template === id}
                title={t(`reqdoc.template.${id}.title`)}
                data-testid={`rd-template-${id}`}
                onClick={() => {
                  setEditing(null);
                  change((s) => withMeta(s, { template: id }));
                }}
              >
                {id.toUpperCase()}
              </button>
            ))}
          </div>
        </Pill>
        <Pill>
          <div className="fl-seg rd-seg" role="group" aria-label={t('reqdoc.lang')}>
            {(['en', 'id'] as const).map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={lang === id}
                aria-label={t(`reqdoc.lang.${id}`)}
                title={t(`reqdoc.lang.${id}`)}
                data-testid={`rd-lang-${id}`}
                onClick={() => change((s) => withMeta(s, { lang: id }))}
              >
                {id.toUpperCase()}
              </button>
            ))}
          </div>
        </Pill>
      </div>

      <div className="rd-tr">
        <Pill>
          <button
            type="button"
            className="fl-btn"
            disabled={!doc}
            title={t('reqdoc.print.title')}
            data-testid="rd-print"
            onClick={() => window.print()}
          >
            <Printer size={16} strokeWidth={1.75} />
            <span className="rd-label">{t('reqdoc.print')}</span>
          </button>
          <button
            type="button"
            className="fl-btn"
            disabled={!doc || busy}
            title={t('reqdoc.docx.title')}
            data-testid="rd-docx"
            onClick={() => void exportDocx()}
          >
            <FileText size={16} strokeWidth={1.75} />
            <span className="rd-label">{busy ? t('reqdoc.exporting') : t('reqdoc.docx')}</span>
          </button>
          <button
            type="button"
            className="fl-btn"
            disabled={!doc}
            title={t('reqdoc.markdown.title')}
            data-testid="rd-markdown"
            onClick={() => doc && downloadMarkdown(doc)}
          >
            <FileDown size={16} strokeWidth={1.75} />
            <span className="rd-label">{t('reqdoc.markdown')}</span>
          </button>
        </Pill>
        <button
          type="button"
          className="fl-btn primary rd-done"
          onClick={close}
          data-testid="rd-done"
        >
          {t('reqdoc.done')}
        </button>
      </div>

      <aside className="rd-rail fl-card" data-testid="rd-rail">
        <div className="rd-rail-scroll">
          <div className="fl-overline rd-rail-title">{t('reqdoc.fields')}</div>
          <div className="rd-fields">
            {COVER_FIELDS.map((name) => (
              <CoverField
                key={`${name}:${state.meta[name] ?? ''}`}
                name={name}
                label={t(`reqdoc.field.${name}`)}
                value={state.meta[name] ?? ''}
                placeholder={doc ? doc.meta[name] : ''}
                onCommit={(value) => change((s) => withMeta(s, { [name]: value }))}
              />
            ))}
          </div>
          <div className="fl-overline rd-rail-title">{t('reqdoc.sections')}</div>
          <ul className="rd-sections">
            {doc?.sections
              .filter((s) => s.id !== 'info')
              .map((section) => {
                const confirm = confirmOf(section);
                const title = sectionTitle(section);
                return (
                  <li key={section.id} data-off={section.enabled ? undefined : ''}>
                    <input
                      type="checkbox"
                      className="rd-check"
                      checked={section.enabled}
                      aria-label={t('reqdoc.section.toggle', { section: title })}
                      data-testid={`rd-toggle-${section.id}`}
                      onChange={(event) =>
                        change((s) =>
                          withEnabled(
                            s,
                            section.id,
                            event.target.checked,
                            defaults.get(section.id) ?? true
                          )
                        )
                      }
                    />
                    <button
                      type="button"
                      className="rd-jump"
                      disabled={!section.enabled}
                      title={t('reqdoc.section.show', { section: title })}
                      onClick={() => goTo(section.id)}
                    >
                      {title}
                    </button>
                    {section.override && (
                      <span className="rd-dot ai" title={t('reqdoc.chip.edited')} />
                    )}
                    {section.enabled &&
                      section.override &&
                      section.override.baseHash !== section.hash && (
                        <span className="rd-dot warn" title={t('reqdoc.chip.outdated')} />
                      )}
                    {section.enabled && confirm > 0 && (
                      <span className="rd-count" title={t('reqdoc.chip.confirm', { n: confirm })}>
                        {confirm}
                      </span>
                    )}
                  </li>
                );
              })}
          </ul>
        </div>
      </aside>

      <div className="rd-paper-wrap" ref={paperRef} data-testid="rd-paper-wrap">
        {ready && (
          <div
            className="rd-ready fl-pill round"
            role="status"
            aria-label={t('reqdoc.ready.label')}
            data-testid="rd-readiness"
          >
            <span
              className="rd-stat"
              data-zero={ready.confirm === 0 ? '' : undefined}
              data-testid="rd-ready-confirm"
            >
              <b>{ready.confirm}</b> {t('reqdoc.ready.confirm')}
            </span>
            <span
              className="rd-stat"
              data-zero={ready.questions === 0 ? '' : undefined}
              data-testid="rd-ready-questions"
            >
              <b>{ready.questions}</b>{' '}
              {t(
                ready.questions === 1
                  ? 'reqdoc.ready.questions.one'
                  : 'reqdoc.ready.questions.other'
              )}
            </span>
            <span
              className="rd-stat"
              data-zero={ready.outdated === 0 ? '' : undefined}
              data-warn={ready.outdated > 0 ? '' : undefined}
              data-testid="rd-ready-outdated"
            >
              <b>{ready.outdated}</b> {t('reqdoc.ready.outdated')}
            </span>
          </div>
        )}

        {doc ? (
          <div className="rd-paper" data-testid="rd-paper">
            <ReqDocPaper doc={doc} diagramSrc={diagramSrc} actions={actions} />
          </div>
        ) : (
          <div className="rd-loading">{t('reqdoc.loading')}</div>
        )}
      </div>

      {(saveFailed || failed) && (
        <div className="rd-banner fl-pill" role="alert" data-testid="rd-banner">
          <TriangleAlert size={14} strokeWidth={1.75} aria-hidden="true" />
          {failed ? t('reqdoc.export.failed') : t('reqdoc.save.failed')}
        </div>
      )}

      {/* What the browser prints: the page alone, outside the app's layout (see reqdoc.css). */}
      {doc &&
        createPortal(
          <div id="reqdoc-print" className="rd-print" data-testid="rd-print-root">
            <ReqDocPaper doc={doc} diagramSrc={diagramSrc} />
          </div>,
          document.body
        )}
    </div>
  );
}
