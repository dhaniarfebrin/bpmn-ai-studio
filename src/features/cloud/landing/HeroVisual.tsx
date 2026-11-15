import { useT } from '@/i18n';

const INK = '#334155';
const lines = (text: string) => text.split('|');

/** Static "chat becomes diagram" picture for the hero. The diagram builds up node by node (CSS only). */
export function HeroVisual() {
  const t = useT();
  // Nodes pop in one after another; the arrows (first group) come last so the lines join finished nodes.
  const delay = (i: number) => ({ animationDelay: `${0.9 + i * 0.12}s` });
  const node = (x: number, key: 'ask' | 'manager' | 'hr', i: number) => {
    const [a, b] = lines(t(`landing.visual.${key}`));
    return (
      <g key={key} style={delay(i)}>
        <rect x={x} y="70" width="98" height="60" rx="10" fill="#eef2ff" stroke="#4338ca" strokeWidth="2" />
        <text x={x + 49} y="97" textAnchor="middle" fontSize="13" fontWeight="600" fill="#0f172a">{a}</text>
        <text x={x + 49} y="114" textAnchor="middle" fontSize="13" fontWeight="600" fill="#0f172a">{b}</text>
      </g>
    );
  };
  return (
    <div
      className="landing-rise mx-auto mt-16 flex max-w-[1080px] flex-wrap gap-5 rounded-[28px] bg-[#e4e7f5] p-5 text-left"
      style={{ animationDelay: '0.5s' }}
      data-testid="landing-hero-visual"
    >
      <div className="flex min-w-0 max-w-full flex-[1_1_300px] flex-col gap-3.5 rounded-[18px] border border-slate-200 bg-white p-[22px]">
        <div className="text-[13px] font-semibold uppercase tracking-wider text-slate-600">{t('landing.visual.chat')}</div>
        <div
          className="landing-bubble max-w-[92%] self-end rounded-2xl rounded-br-sm bg-indigo-700 px-4 py-3.5 text-base leading-normal text-white"
          style={{ animationDelay: '0.9s' }}
        >
          {t('landing.visual.prompt')}
        </div>
        <div
          className="landing-bubble max-w-[92%] self-start rounded-2xl rounded-bl-sm bg-slate-100 px-4 py-3.5 text-base leading-normal"
          style={{ animationDelay: '1.6s' }}
        >
          {t('landing.visual.reply')}
        </div>
        <div className="mt-auto flex items-center gap-2.5 rounded-xl border border-slate-300 py-1.5 pl-3.5 pr-1.5 text-[15px] text-slate-500">
          <span className="flex-1">{t('landing.visual.input')}</span>
          <span className="inline-flex min-h-9 items-center rounded-lg bg-slate-900 px-3.5 font-semibold text-white">
            {t('landing.visual.send')}
          </span>
        </div>
      </div>
      <div className="landing-diagram flex min-w-0 max-w-full flex-[2_1_460px] flex-col gap-3.5 rounded-[18px] border border-slate-200 bg-white p-[22px]">
        <div className="text-[13px] font-semibold uppercase tracking-wider text-slate-600">{t('landing.visual.diagram')}</div>
        <div className="flex flex-1 items-center overflow-x-auto">
          <svg viewBox="0 0 560 210" role="img" aria-label={t('landing.visual.aria')} className="h-auto w-full min-w-[480px]">
            <defs>
              <marker id="landing-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
                <path d="M0 0L10 5L0 10z" fill={INK} />
              </marker>
            </defs>
            <g fill="none" stroke={INK} strokeWidth="2" markerEnd="url(#landing-arrow)" style={delay(7)}>
              <path d="M44 100H64" />
              <path d="M164 100H190" />
              <path d="M290 100H312" />
              <path d="M364 100H388" />
              <path d="M488 100H504" />
              <path d="M338 126V176H524V118" />
            </g>
            <circle cx="30" cy="100" r="14" fill="#fff" stroke={INK} strokeWidth="2" style={delay(0)} />
            {node(66, 'ask', 1)}
            {node(192, 'manager', 2)}
            <g style={delay(3)}>
              <path d="M338 74L364 100L338 126L312 100z" fill="#fef3c7" stroke="#b45309" strokeWidth="2" />
              <text x="338" y="56" textAnchor="middle" fontSize="13" fontWeight="600" fill="#0f172a">{t('landing.visual.long')}</text>
              <text x="363" y="90" fontSize="12" fill="#475569">{t('landing.visual.yes')}</text>
              <text x="346" y="194" fontSize="12" fill="#475569">{t('landing.visual.no')}</text>
            </g>
            {node(390, 'hr', 4)}
            <circle cx="520" cy="100" r="16" fill="#fff" stroke={INK} strokeWidth="4" style={delay(5)} />
          </svg>
        </div>
      </div>
    </div>
  );
}
