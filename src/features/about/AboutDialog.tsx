import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useT } from '@/i18n';
import { APP_INFO, versionLabel } from '@/lib/appInfo';

const LINK = 'text-indigo-600 underline-offset-2 hover:underline';

function External({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={LINK}>
      {children}
    </a>
  );
}

export function AboutDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const { links } = APP_INFO;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="about-dialog">
        <DialogHeader>
          <DialogTitle>{APP_INFO.name}</DialogTitle>
          <DialogDescription data-testid="about-version">{t('about.version', { version: versionLabel() })}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm text-slate-700">
          <p>{t('about.madeBy', { author: APP_INFO.author })}</p>
          <p className="flex flex-wrap gap-x-3 gap-y-1">
            <External href={links.github}>GitHub</External>
            <External href={links.linkedin}>LinkedIn</External>
            <External href={links.instagram}>Instagram</External>
            <External href={links.email}>{t('about.email')}</External>
          </p>
          <p>{t('about.license', { license: APP_INFO.license })}</p>
          <div>
            <h3 className="font-medium text-slate-900">{t('about.thirdParty')}</h3>
            <ul className="mt-1 list-disc pl-5 text-xs text-slate-600">
              {APP_INFO.thirdParty.map((item) => (
                <li key={item.name}>
                  {item.name}: {item.license}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
