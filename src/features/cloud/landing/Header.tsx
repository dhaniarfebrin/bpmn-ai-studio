import { useT } from '@/i18n';

/** Brand and anchor links; sign-in and language live in the hero and footer so each test id stays unique. */
export function Header() {
  const t = useT();
  const links = [
    ['#how', 'landing.nav.how'],
    ['#features', 'landing.nav.features'],
    ['#faq', 'landing.nav.faq'],
  ] as const;
  return (
    <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-5">
      <a href="#top" className="flex items-center gap-2.5 text-[19px] font-bold tracking-tight text-slate-900">
        <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
          <rect width="32" height="32" rx="9" fill="#4338ca" />
          <circle cx="8.5" cy="16" r="3" fill="none" stroke="#fff" strokeWidth="2" />
          <rect x="13.5" y="11.5" width="9" height="9" rx="2" fill="none" stroke="#fff" strokeWidth="2" />
          <path d="M11.5 16h2M22.5 16h2.5" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
        </svg>
        BPMN AI Studio
      </a>
      <nav aria-label="Main" className="hidden items-center gap-7 md:flex">
        {links.map(([href, key]) => (
          <a key={href} href={href} className="text-[15px] font-medium text-slate-700 hover:text-indigo-700">
            {t(key)}
          </a>
        ))}
      </nav>
    </header>
  );
}
