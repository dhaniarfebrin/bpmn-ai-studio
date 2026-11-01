import { LoaderCircle } from 'lucide-react';
import { useT } from '@/i18n';
import type { MessageKey } from '@/i18n';
import type { FormStatus, TaskRow } from './taskRows';

const STATUS_LABEL: Record<FormStatus, MessageKey> = {
  none: 'forms.status.none',
  ai: 'forms.status.ai',
  edited: 'forms.status.edited',
  stale: 'forms.status.stale',
};
const STATUS_CHIP: Record<FormStatus, string> = {
  none: 'muted',
  ai: 'ai',
  edited: 'muted',
  stale: 'warn',
};

/** Where a task's form stands: none, AI, edited, outdated, or being written. */
export function StatusBadge({
  status,
  progress,
}: {
  status: FormStatus;
  progress?: TaskRow['progress'];
}) {
  const t = useT();
  if (progress === 'writing' || progress === 'drafted')
    return (
      <span className="fl-chip ai ff-mini" data-status="writing">
        <LoaderCircle className="ft-spin" aria-hidden="true" />
        {t('forms.status.writing')}
      </span>
    );
  if (progress === 'queued')
    return (
      <span className="fl-chip muted ff-mini" data-status="queued">
        {t('forms.status.queued')}
      </span>
    );
  return (
    <span className={`fl-chip ${STATUS_CHIP[status]} ff-mini`} data-status={status}>
      {t(STATUS_LABEL[status])}
    </span>
  );
}
