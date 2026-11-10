import { lazy, Suspense, useEffect, useRef } from 'react';
import { Notice, NoticeAction, NoticeCard } from '@/components/notices';
import { reconcileForms } from '@/lib/forms/formStorage';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/i18n';
import { useFormsStore } from './formsStore';
import { useFormBadges, useFormGhosts } from './useFormBadges';
import { useGenerateForms } from './useFormsActions';
import { useTaskRows } from './taskRows';
import './forms.css';

// The workspace is the heavy part: it loads when the first form is opened.
const FormWorkspace = lazy(() => import('./FormWorkspace'));
const Walkthrough = lazy(() => import('./Walkthrough'));

/**
 * Everything the forms feature does without being asked, mounted once inside the canvas: loads the forms of the
 * diagram, re-attaches a form to a renamed task (and says so), offers forms after the first diagram, paints the
 * badges, and shows the workspace.
 */
export function FormsHost() {
  const t = useT();
  const { rows } = useTaskRows();
  const graph = useAppStore((s) => s.richGraph);
  const isConfigured = useAppStore((s) => s.isConfigured);
  const open = useFormsStore((s) => s.workspaceOpen);
  const walking = useFormsStore((s) => s.walkOpen);
  const reattached = useFormsStore((s) => s.reattached);
  const offer = useFormsStore((s) => s.offer);
  const offerHeld = useFormsStore((s) => s.offerHeld);
  const forms = useFormsStore((s) => s.forms);
  const removed = useFormsStore((s) => s.removed);
  const generate = useGenerateForms();
  useFormBadges();
  useFormGhosts();

  useEffect(() => {
    useFormsStore.getState().reloadForms();
  }, []);

  // A diagram that changes can leave a form without its task, or a task without its form: match them by name.
  const taskKey = rows.map((r) => `${r.id}\u0000${r.name}`).join('\n');
  useEffect(() => {
    if (rows.length === 0) return;
    const result = reconcileForms(rows.map(({ id, name }) => ({ id, name })));
    const store = useFormsStore.getState();
    if (result.reattached.length > 0)
      store.setReattached([...store.reattached, ...result.reattached]);
    store.reloadForms();
    // `rows` is read through `taskKey`: it only changes when a task id or name does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskKey]);

  // The first diagram of a session: a task count that goes from none to some, with no form yet.
  const previous = useRef(rows.length);
  useEffect(() => {
    if (
      previous.current === 0 &&
      rows.length > 0 &&
      Object.keys(forms).length === 0 &&
      isConfigured
    )
      useFormsStore.getState().setOffer(true);
    if (rows.length === 0) useFormsStore.getState().setOffer(false);
    previous.current = rows.length;
  }, [rows.length, forms, isConfigured]);

  // A form that exists answers the offer, wherever it came from (the + Form ghost, Start blank, a template).
  useEffect(() => {
    if (offer && Object.keys(forms).length > 0) useFormsStore.getState().setOffer(false);
  }, [offer, forms]);

  // The toast after a removal offers Undo for a few seconds.
  useEffect(() => {
    if (!removed) return;
    const timer = window.setTimeout(() => useFormsStore.getState().setRemoved(null), 5000);
    return () => window.clearTimeout(timer);
  }, [removed]);

  // A reset or an empty diagram leaves nothing to show.
  useEffect(() => {
    if (!graph) {
      const store = useFormsStore.getState();
      store.closeWorkspace();
      store.closeWalk();
      store.setReview(null);
    }
  }, [graph]);

  return (
    <>
      {offer && !offerHeld && !open && Object.keys(forms).length === 0 && (
        <Notice order={3}>
          <NoticeCard
            tone="info"
            testId="forms-offer"
            title={
              rows.length === 1
                ? t('forms.offer.title.one')
                : t('forms.offer.title', { n: rows.length })
            }
            dismissLabel={t('forms.offer.dismiss')}
            onDismiss={() => useFormsStore.getState().setOffer(false)}
            action={
              <NoticeAction
                onClick={() => {
                  useFormsStore.getState().setOffer(false);
                  void generate();
                }}
              >
                {t('forms.offer.action')}
              </NoticeAction>
            }
          />
        </Notice>
      )}
      {reattached.length > 0 && (
        <Notice order={4}>
          <NoticeCard
            tone="info"
            testId="forms-reattached"
            title={
              reattached.length === 1
                ? t('forms.reattached.title', { n: 1 })
                : t('forms.reattached.title.other', { n: reattached.length })
            }
            dismissLabel={t('forms.reattached.dismiss')}
            onDismiss={() => useFormsStore.getState().setReattached([])}
          >
            {reattached.map((r) => r.name).join(', ')}
          </NoticeCard>
        </Notice>
      )}
      {removed && (
        <Notice order={5}>
          <NoticeCard
            tone="success"
            testId="forms-removed"
            title={removed.text}
            dismissLabel={t('common.dismiss')}
            onDismiss={() => useFormsStore.getState().setRemoved(null)}
            action={
              <NoticeAction
                onClick={() => {
                  removed.undo();
                  useFormsStore.getState().setRemoved(null);
                }}
              >
                {t('forms.editor.undo')}
              </NoticeAction>
            }
          />
        </Notice>
      )}
      {open && (
        <Suspense fallback={null}>
          <FormWorkspace />
        </Suspense>
      )}
      {walking && (
        <Suspense fallback={null}>
          <Walkthrough />
        </Suspense>
      )}
    </>
  );
}
