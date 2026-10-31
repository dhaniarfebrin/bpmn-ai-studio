import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { ChangeItem, ChangeKind } from '../types';
import { useT } from '@/i18n';

const PREVIEW_ITEMS = 3;

// A letter-sized mark per kind, on a soft tile of the kind's colour (mockup .changes .k).
const KIND_STYLE: Record<ChangeKind, { mark: string; tone: string }> = {
  added: { mark: '+', tone: 'bg-[var(--ok-soft)] text-[var(--ok)]' },
  removed: { mark: '\u2212', tone: 'bg-[var(--danger-soft)] text-[var(--danger)]' },
  updated: { mark: '~', tone: 'bg-[var(--warn-soft)] text-[var(--warn)]' },
  renamed: { mark: '~', tone: 'bg-[var(--warn-soft)] text-[var(--warn)]' },
  other: { mark: '\u2022', tone: 'bg-surface-3 text-slate-400' },
};

// What an applied edit changed: a count, the first few lines, the rest on demand.
export function ChangeList({ changes }: { changes: ChangeItem[] }) {
  const t = useT();
  const [open, setOpen] = useState(true);
  const [all, setAll] = useState(false);
  const shown = all ? changes : changes.slice(0, PREVIEW_ITEMS);
  const hidden = changes.length - PREVIEW_ITEMS;
  return (
    <div data-testid="change-list" className="fl-nested mt-2.5 px-2.5 py-2">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center justify-between rounded-md text-[13px] font-semibold text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
      >
        <span>{changes.length === 1 ? t('chat.changesOne') : t('chat.changesMany', { n: changes.length })}</span>
        <ChevronDown
          aria-hidden="true"
          className={`h-3.5 w-3.5 text-slate-400 transition-transform duration-150 motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && (
        <>
          <ul>
            {shown.map((item, index) => {
              const { mark, tone } = KIND_STYLE[item.kind];
              return (
                <li key={index} className="mt-1.5 flex items-start gap-2 text-[13px] leading-normal text-slate-600">
                  <span
                    aria-hidden="true"
                    className={`mt-px flex h-[18px] w-[18px] flex-none items-center justify-center rounded-md text-xs font-bold ${tone}`}
                  >
                    {mark}
                  </span>
                  <span className="min-w-0 break-words">{item.text}</span>
                </li>
              );
            })}
          </ul>
          {hidden > 0 && (
            <button
              type="button"
              onClick={() => setAll((value) => !value)}
              className="mt-2 rounded-md text-xs font-medium text-indigo-600 hover:text-indigo-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              {all ? t('chat.showFewerChanges') : t('chat.showAllChanges', { n: changes.length })}
            </button>
          )}
        </>
      )}
    </div>
  );
}
