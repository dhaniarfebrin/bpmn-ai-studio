import { useState } from 'react';
import { ChevronDown, Circle, Minus, Pencil, Plus, type LucideIcon } from 'lucide-react';
import type { ChangeItem, ChangeKind } from '../types';
import { useT } from '@/i18n';

const PREVIEW_ITEMS = 3;

const KIND_STYLE: Record<ChangeKind, { icon: LucideIcon; tone: string }> = {
  added: { icon: Plus, tone: 'text-emerald-600' },
  removed: { icon: Minus, tone: 'text-rose-600' },
  updated: { icon: Pencil, tone: 'text-amber-600' },
  renamed: { icon: Pencil, tone: 'text-amber-600' },
  other: { icon: Circle, tone: 'text-slate-400' },
};

// What an applied edit changed: a count, the first few lines, the rest on demand.
export function ChangeList({ changes }: { changes: ChangeItem[] }) {
  const t = useT();
  const [open, setOpen] = useState(true);
  const [all, setAll] = useState(false);
  const shown = all ? changes : changes.slice(0, PREVIEW_ITEMS);
  const hidden = changes.length - PREVIEW_ITEMS;
  return (
    <div data-testid="change-list" className="rounded-xl bg-slate-50 px-3 py-2">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center justify-between rounded-md text-sm font-medium text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
      >
        <span>{changes.length === 1 ? t('chat.changesOne') : t('chat.changesMany', { n: changes.length })}</span>
        <ChevronDown
          aria-hidden="true"
          className={`h-4 w-4 text-slate-400 transition-transform duration-150 motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && (
        <>
          <ul className="mt-2 flex flex-col gap-1.5">
            {shown.map((item, index) => {
              const { icon: Icon, tone } = KIND_STYLE[item.kind];
              return (
                <li key={index} className="flex items-start gap-2 text-sm leading-5 text-slate-600">
                  <Icon aria-hidden="true" className={`mt-0.5 h-4 w-4 flex-shrink-0 ${tone}`} />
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
