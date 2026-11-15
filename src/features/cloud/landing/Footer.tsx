import { Button } from '@/components/ui/button';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/i18n';
import { APP_INFO } from '@/lib/appInfo';
import { AboutLink } from '@/features/about/AboutLink';

export function Footer() {
  const t = useT();
  const locale = useAppStore((state) => state.locale);
  const setLocale = useAppStore((state) => state.setLocale);
  return (
    <footer className="flex flex-col items-center gap-2 text-xs text-slate-500">
      <Button variant="ghost" size="sm" onClick={() => setLocale(locale === 'en' ? 'id' : 'en')} data-testid="landing-language">
        {t('home.language')}
      </Button>
      <p>
        {t('about.madeBy', { author: APP_INFO.author })} · <AboutLink />
      </p>
    </footer>
  );
}
