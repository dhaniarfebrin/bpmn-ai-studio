import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/i18n';
import { listTemplates } from '@/features/chat/templates';
import { Section } from './Section';

const GLYPH_COLORS = ['#4338ca', '#0f766e', '#b45309'];

/** A tiny start-task-decision-end flow, drawn inline so the card needs no canvas code. */
function FlowGlyph({ color }: { color: string }) {
  return (
    <svg width="120" height="36" viewBox="0 0 120 36" aria-hidden="true">
      <g fill="none" stroke={color} strokeWidth="2">
        <circle cx="10" cy="18" r="6" />
        <path d="M16 18h12" />
        <rect x="28" y="8" width="26" height="20" rx="5" />
        <path d="M54 18h14" />
        <path d="M76 8l9 10-9 10-9-10z" />
        <path d="M85 18h14" />
        <circle cx="106" cy="18" r="6" strokeWidth="4" />
      </g>
    </svg>
  );
}

/** Text cards with a small flow glyph: drawing the real diagrams would pull the canvas chunk onto the landing. */
export function TemplateGallery() {
  const t = useT();
  const locale = useAppStore((state) => state.locale);
  return (
    <Section title={t('landing.templates.title')} sub={t('landing.templates.sub')} testId="landing-templates">
      <ul className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {listTemplates(locale).map((template, i) => (
          <li
            key={template.id}
            data-reveal="tpl"
            className="flex flex-col gap-3 rounded-[18px] border border-slate-200 bg-white p-6 transition duration-[250ms] hover:-translate-y-1 hover:border-indigo-200 hover:shadow-[0_16px_36px_rgba(15,23,42,0.10)]"
          >
            <FlowGlyph color={GLYPH_COLORS[i % GLYPH_COLORS.length]} />
            <h3 className="text-xl font-bold tracking-tight text-slate-900">{template.title}</h3>
            <p className="leading-relaxed text-slate-600">{template.summary}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}
