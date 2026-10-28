import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/i18n';

// Applies immediately: the store moves the key between localStorage and sessionStorage.
export function RememberKeyField() {
  const t = useT();
  const rememberKey = useAppStore((state) => state.rememberKey);
  const setRememberKey = useAppStore((state) => state.setRememberKey);
  return (
    <div className="flex items-start gap-2">
      <input
        id="remember-key"
        type="checkbox"
        checked={rememberKey}
        onChange={(e) => setRememberKey(e.target.checked)}
        aria-describedby="remember-key-help"
        className="mt-0.5"
      />
      <div>
        <label htmlFor="remember-key" className="text-sm text-slate-900">
          {t('settings.rememberKey')}
        </label>
        <p id="remember-key-help" className="text-xs text-slate-500">
          {t('settings.rememberKeyHelp')}
        </p>
      </div>
    </div>
  );
}
