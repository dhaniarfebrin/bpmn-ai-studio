import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/i18n';
import { listTemplates } from '@/features/chat/templates';
import { Section } from './Section';

/** Text cards only: drawing the diagrams would pull the canvas chunk onto the landing. */
export function TemplateGallery() {
  const t = useT();
  const locale = useAppStore((state) => state.locale);
  return (
    <Section title={t('landing.templates.title')} testId="landing-templates">
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {listTemplates(locale).map((template) => (
          <li key={template.id} className="flex flex-col gap-1 rounded-lg border border-slate-200 bg-white p-4">
            <h3 className="font-medium text-slate-900">{template.title}</h3>
            <p className="text-sm text-slate-600">{template.summary}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}
