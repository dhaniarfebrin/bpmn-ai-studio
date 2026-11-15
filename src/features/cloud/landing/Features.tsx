import {
  ClipboardList,
  Download,
  FileText,
  Link2,
  MessagesSquare,
  RefreshCw,
  Table2,
  Video,
  type LucideIcon,
} from 'lucide-react';
import { useT } from '@/i18n';
import { Section } from './Section';

const ICONS: LucideIcon[] = [MessagesSquare, ClipboardList, Table2, FileText, Video, Download, Link2, RefreshCw];

export function Features() {
  const t = useT();
  return (
    <Section
      id="features"
      title={t('landing.features.title')}
      testId="landing-features"
      band="border-y border-slate-200 bg-white"
    >
      <ul className="grid gap-x-5 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
        {([1, 2, 3, 4, 5, 6, 7, 8] as const).map((n) => {
          const Icon = ICONS[n - 1];
          return (
            <li key={n} data-reveal="feat" className="group flex flex-col gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700 transition duration-[250ms] group-hover:-rotate-[4deg] group-hover:scale-110 group-hover:bg-indigo-100">
                <Icon className="h-6 w-6" strokeWidth={1.8} aria-hidden />
              </span>
              <h3 className="text-[19px] font-bold tracking-tight text-slate-900">{t(`landing.feature.${n}.title`)}</h3>
              <p className="leading-relaxed text-slate-600">{t(`landing.feature.${n}.body`)}</p>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
