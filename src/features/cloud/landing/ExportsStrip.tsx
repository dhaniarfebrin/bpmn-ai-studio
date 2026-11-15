import { useT } from '@/i18n';

/** One line under the hero: what the app exports. */
export function ExportsStrip() {
  const t = useT();
  return (
    <div className="border-y border-slate-200 bg-white" data-testid="landing-exports">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-7 gap-y-3 px-6 py-5 text-[15px] font-medium text-slate-700">
        <span>{t('landing.exports.lead')}</span>
        <b className="text-slate-900">Camunda 7</b>
        <b className="text-slate-900">Camunda 8</b>
        <span>BPMN</span>
        <span>{t('landing.exports.forms')}</span>
        <span>{t('landing.exports.dmn')}</span>
        <span>{t('landing.exports.doc')}</span>
        <span>{t('landing.exports.video')}</span>
      </div>
    </div>
  );
}
