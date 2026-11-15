import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';

interface Props {
  onClick: () => void;
  waiting: boolean;
  testId: string;
}

/** The Google sign-in button; the landing shows it in the hero and again at the bottom. */
export function SignInButton({ onClick, waiting, testId }: Props) {
  const t = useT();
  return (
    <Button onClick={onClick} disabled={waiting} data-testid={testId}>
      {waiting && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
      {waiting ? t('setup.signingIn') : t('setup.option.signIn')}
    </Button>
  );
}
