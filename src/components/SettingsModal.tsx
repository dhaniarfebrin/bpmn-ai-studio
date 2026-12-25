import { useState } from 'react';
import { Loader } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { RememberKeyField } from '@/components/RememberKeyField';
import { AiHowToKey, AiKeyField, AiKeyNotices, AiProviderFields } from '@/components/AiKeyFields';
import { useAiKeyForm } from '@/components/useAiKeyForm';
import { ChatgptConnect } from '@/components/ChatgptConnect';
import { isLocalBuild } from '@/lib/chatgpt/status';
import { useAppStore } from '@/store/useAppStore';
import { useT, type Locale } from '@/i18n';
import { APP_INFO, versionLabel } from '@/lib/appInfo';
import { AboutLink } from '@/features/about/AboutLink';

type SettingsTab = 'general' | 'ai';

interface SettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** The gear: Settings with a General tab (language, import note) and an AI tab (the API-key form). */
export function SettingsModal({ open, onOpenChange }: SettingsModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* The body mounts with the dialog, so closing drops unsaved state and reopening starts from the stored config. */}
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <SettingsBody onOpenChange={onOpenChange} />
      </DialogContent>
    </Dialog>
  );
}

function SettingsBody({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const locale = useAppStore((state) => state.locale);
  const setLocale = useAppStore((state) => state.setLocale);
  const configured = useAppStore((state) => state.isConfigured);
  const form = useAiKeyForm(onOpenChange);
  // The ChatGPT sign-in has its own Sign out; it holds no key to clear.
  const usesChatgpt = useAppStore((state) => state.provider === 'chatgpt');
  const [tab, setTab] = useState<SettingsTab>('ai');
  const tabs: { id: SettingsTab; label: string }[] = [
    { id: 'general', label: t('settings.tab.general') },
    { id: 'ai', label: t('settings.tab.ai') },
  ];

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('settings.title')}</DialogTitle>
        <DialogDescription>{t('settings.desc')}</DialogDescription>
      </DialogHeader>
      <div className="fl-seg" role="tablist" aria-label={t('settings.tabs.label')}>
        {tabs.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`settings-tab-${id}`}
            aria-selected={tab === id}
            aria-controls="settings-tabpanel"
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="space-y-4 py-2" role="tabpanel" id="settings-tabpanel" aria-labelledby={`settings-tab-${tab}`}>
        {tab === 'general' ? (
          <>
            <div className="space-y-2">
              <label htmlFor="language" className="text-sm font-medium text-slate-900">
                {t('settings.language')}
              </label>
              <select
                id="language"
                value={locale}
                onChange={(e) => setLocale(e.target.value as Locale)}
                className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white text-slate-900 text-sm focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500"
              >
                <option value="en">English</option>
                <option value="id">Bahasa Indonesia</option>
              </select>
            </div>
            <details className="text-xs text-slate-500">
              <summary className="cursor-pointer font-medium text-slate-600">
                {t('settings.importSupported')}
              </summary>
              <p className="mt-1 leading-relaxed">{t('settings.importSupportedBody')}</p>
            </details>
            <div className="border-t border-slate-200 pt-3 text-xs text-slate-500" data-testid="settings-about">
              <p>
                {APP_INFO.name} {t('about.version', { version: versionLabel() })}
              </p>
              <p>{t('about.madeBy', { author: APP_INFO.author })} · <AboutLink /></p>
            </div>
          </>
        ) : (
          <>
            {isLocalBuild() && <ChatgptConnect onOpenChange={onOpenChange} />}
            <AiKeyNotices form={form} />
            <AiKeyField form={form} />
            {form.testResult && (
              <p
                className={`text-xs ${form.testResult.ok ? 'text-emerald-600' : 'text-red-600'}`}
                role="status"
              >
                {form.testResult.message}
              </p>
            )}
            <AiHowToKey form={form} />
            <AiProviderFields form={form} />
            <RememberKeyField />
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={form.handleTestConnection}
                disabled={!form.apiKey.trim() || form.isTesting || form.isFetching}
                className="flex-shrink-0"
              >
                {form.isTesting ? t('settings.testing') : t('settings.testConnection')}
              </Button>
              {configured && !usesChatgpt && (
                <button
                  type="button"
                  onClick={form.handleClearKey}
                  className="text-xs font-medium text-red-600 hover:text-red-700"
                >
                  {t('settings.clearKey')}
                </button>
              )}
            </div>
            {form.selectedProvider !== 'deepseek' && (
              <p className="text-xs text-slate-500">{t('settings.modelTip')}</p>
            )}
          </>
        )}
      </div>
      <DialogFooter className="gap-2 sm:flex-wrap sm:space-x-0">
        {tab === 'ai' ? (
          <>
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={form.isFetching}>
              {t('common.cancel')}
            </Button>
            <Button onClick={form.handleSave} disabled={form.isSaveDisabled} className="flex items-center gap-2">
              {form.isFetching ? (
                <>
                  <Loader className="w-4 h-4 animate-spin" />
                  {t('settings.fetching')}
                </>
              ) : (
                t('settings.save')
              )}
            </Button>
          </>
        ) : (
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.close')}
          </Button>
        )}
      </DialogFooter>
    </>
  );
}
