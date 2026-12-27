import { useState } from 'react';
import { Check, LocateFixed } from 'lucide-react';
import { useDmnStore } from '@/features/dmn/dmnStore';
import { useFormsStore } from '@/features/forms/formsStore';
import { useT } from '@/i18n';
import type { Finding } from '../submit/findings';

interface FindingCardsProps {
  findings: Finding[];
  /** Only the newest message with findings offers Apply. */
  latest: boolean;
  isLoading: boolean;
  /** False when the step is no longer in the diagram. */
  onShow?: (id: string) => boolean | Promise<boolean>;
  onApply?: (finding: Finding) => void;
}

const BUTTON =
  'inline-flex items-center gap-1.5 rounded-lg border border-hair bg-white px-2.5 py-1 text-[12.5px] text-slate-600 transition-colors duration-150 hover:bg-surface-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50 motion-reduce:transition-none';

/** The problems a check of the diagram found, one card each. */
export function FindingCards({ findings, latest, isLoading, onShow, onApply }: FindingCardsProps) {
  const t = useT();
  // The canvas is out of sight behind the Forms or Decisions workspace.
  const dmnOpen = useDmnStore((state) => state.workspaceOpen);
  const formsOpen = useFormsStore((state) => state.workspaceOpen);
  const covered = dmnOpen || formsOpen;
  const [applied, setApplied] = useState<number[]>([]);
  const [gone, setGone] = useState<number[]>([]);

  return (
    <ul aria-label={t('chat.findings.count', { count: findings.length })} className="-mt-3.5 flex flex-col gap-2">
      {findings.map((finding, index) => {
        const { elementId, name } = finding;
        const applyLabel = t(applied.includes(index) ? 'chat.findings.applyAgain' : 'chat.findings.apply');
        return (
          <li
            key={index}
            data-testid="chat-finding"
            className="rounded-xl border border-hair bg-white px-3 py-[9px] text-[13px] leading-normal text-slate-600"
          >
            {name && <p className="break-words font-semibold text-slate-900">{name}</p>}
            <p className="break-words">{finding.problem}</p>
            <p className="break-words text-slate-500">{finding.fix}</p>
            {gone.includes(index) && (
              <p role="status" className="mt-1 text-slate-500">
                {t('chat.findings.gone')}
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              {elementId && (
                <button
                  type="button"
                  className={BUTTON}
                  aria-label={name ? `${t('chat.findings.show')}: ${name}` : undefined}
                  disabled={covered || !onShow}
                  onClick={async () => {
                    const found = await onShow?.(elementId);
                    setGone((prev) => (found ? prev.filter((i) => i !== index) : [...prev, index]));
                  }}
                >
                  <LocateFixed aria-hidden="true" className="h-3.5 w-3.5 flex-none text-slate-400" />
                  {t('chat.findings.show')}
                </button>
              )}
              {latest && (
                <button
                  type="button"
                  className={BUTTON}
                  aria-label={name ? `${applyLabel}: ${name}` : undefined}
                  disabled={covered || isLoading || !onApply}
                  onClick={() => {
                    setApplied((prev) => [...prev, index]);
                    onApply?.(finding);
                  }}
                >
                  <Check aria-hidden="true" className="h-3.5 w-3.5 flex-none text-slate-400" />
                  {applyLabel}
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
