const EXAMPLES = [
  'Customer places an order online. The warehouse packs and ships it. Finance sends the invoice. If the item is out of stock, notify the customer and cancel the order.',
  'Proses pengajuan cuti: karyawan mengisi form, atasan menyetujui atau menolak, cuti lebih dari 5 hari perlu persetujuan HR, lalu sistem HRIS memotong saldo cuti.',
  'IT incident: a user reports a problem, the helpdesk triages it, and if it is not solved within 4 hours it is escalated to an engineer.',
];

interface EmptyStateProps {
  onPick: (text: string) => void;
}

export function EmptyState({ onPick }: EmptyStateProps) {
  return (
    <div className="pointer-events-none absolute bottom-44 left-1/2 z-10 -translate-x-1/2 w-[min(640px,calc(100vw-2rem))]">
      <div className="pointer-events-auto rounded-xl border border-slate-200 bg-white/95 p-4 shadow-lg backdrop-blur">
        <h2 className="text-base font-semibold text-slate-900">
          Describe a process in your own words
        </h2>
        <div className="mt-3 space-y-2">
          {EXAMPLES.map((text) => (
            <button
              key={text}
              type="button"
              onClick={() => onPick(text)}
              className="block w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {text}
            </button>
          ))}
        </div>
        <p className="mt-3 text-xs text-slate-500">
          You can also import a .bpmn file with the upload button, or ask questions once a diagram
          exists.
        </p>
      </div>
    </div>
  );
}
