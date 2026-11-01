import { useT } from '@/i18n';
import { useFormsStore, type FormsTab } from './formsStore';
import { useVisibleTab } from './useVisibleTab';

/** The segmented control on top of the Properties card. The bpmn-js panel stays mounted under the Properties tab. */
export function FormsTabs() {
  const t = useT();
  const { tab, hasDecisionTab } = useVisibleTab();
  const setTab = useFormsStore((s) => s.setTab);
  const pending = useFormsStore((s) => s.review !== null || (s.gen !== null && !s.gen.error));
  const tabs: { id: FormsTab; label: string }[] = [
    { id: 'properties', label: t('forms.tab.properties') },
    { id: 'form', label: t('forms.tab.form') },
    ...(hasDecisionTab ? [{ id: 'decision' as const, label: t('dmn.tab.decision') }] : []),
  ];
  return (
    <div className="ft-tabs">
      <div className="fl-seg" role="tablist" aria-label={t('forms.tabs.label')}>
        {tabs.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`forms-tab-${id}`}
            aria-selected={tab === id}
            aria-controls="forms-tabpanel"
            data-testid={`forms-tab-${id}`}
            onClick={() => setTab(id)}
          >
            {label}
            {id === 'form' && pending && <span className="ft-dot" aria-hidden="true" />}
          </button>
        ))}
      </div>
    </div>
  );
}
