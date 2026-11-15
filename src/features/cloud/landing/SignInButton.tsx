import { Loader2 } from 'lucide-react';
import { useT } from '@/i18n';

interface Props {
  onClick: () => void;
  waiting: boolean;
  testId: string;
  /** `light` is for the dark call-to-action band. */
  tone?: 'primary' | 'light';
}

/** The Google sign-in button; the landing shows it in the hero and again in the closing band. */
export function SignInButton({ onClick, waiting, testId, tone = 'primary' }: Props) {
  const t = useT();
  const light = tone === 'light';
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={waiting}
      data-testid={testId}
      className={`inline-flex min-h-12 items-center gap-2.5 rounded-xl px-5 text-base font-semibold transition duration-200 hover:-translate-y-0.5 active:translate-y-0 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-indigo-400 disabled:pointer-events-none disabled:opacity-60 ${
        light
          ? 'bg-white text-indigo-900 shadow-[0_8px_24px_rgba(15,23,42,0.25)] hover:bg-indigo-50'
          : 'bg-indigo-700 text-white shadow-[0_1px_0_#312e81,0_8px_20px_rgba(67,56,202,0.28)] hover:bg-indigo-800'
      }`}
    >
      {waiting ? (
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
      ) : (
        <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
          <circle cx="11" cy="11" r="11" fill={light ? '#4338ca' : '#fff'} />
          <text x="11" y="15.5" textAnchor="middle" fontWeight="700" fontSize="13" fill={light ? '#fff' : '#4338ca'}>
            G
          </text>
        </svg>
      )}
      {waiting ? t('setup.signingIn') : t('setup.option.signIn')}
    </button>
  );
}
