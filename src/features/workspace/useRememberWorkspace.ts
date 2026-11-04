import { useEffect } from 'react';
import { useDmnStore } from '@/features/dmn/dmnStore';
import { openForm } from '@/features/forms/useFormsActions';
import { useFormsStore } from '@/features/forms/formsStore';
import { useReqdocStore } from '@/features/reqdoc/reqdocStore';
import { buildFormContext } from '@/lib/forms/formContext';
import { loadLocation, saveLocation, type WorkspaceLocation } from '@/lib/workspaceLocation';
import { useAppStore } from '@/store/useAppStore';

function currentLocation(): WorkspaceLocation {
  if (useReqdocStore.getState().open) return { workspace: 'doc' };
  if (useDmnStore.getState().workspaceOpen) return { workspace: 'decisions' };
  const forms = useFormsStore.getState();
  const taskId = useAppStore.getState().activeFormTaskId;
  if (forms.workspaceOpen && taskId) return { workspace: 'forms', taskId, view: forms.view };
  return { workspace: 'canvas' };
}

function restore(rec: WorkspaceLocation): void {
  if (rec.workspace === 'doc') {
    if (useAppStore.getState().richGraph) useReqdocStore.getState().openWorkspace();
  } else if (rec.workspace === 'decisions') {
    const dmn = useDmnStore.getState();
    dmn.reload();
    if (useDmnStore.getState().count > 0) dmn.openWorkspace();
  } else if (rec.workspace === 'forms') {
    const graph = useAppStore.getState().richGraph;
    if (!graph || !buildFormContext(graph).tasks.some((task) => task.id === rec.taskId)) return;
    useFormsStore.getState().reloadForms();
    openForm(rec.taskId);
    if (rec.view) useFormsStore.getState().setView(rec.view);
  }
}

/** Reopens the workspace the tab was in before a refresh, then keeps the record current. Reads before it writes. */
export function useRememberWorkspace(): void {
  useEffect(() => {
    const rec = loadLocation();
    if (rec) restore(rec);
    let last = '';
    const write = () => {
      const next = currentLocation();
      const key = JSON.stringify(next);
      if (key === last) return;
      last = key;
      saveLocation(next);
    };
    write();
    const unsubscribe = [
      useFormsStore.subscribe(write),
      useDmnStore.subscribe(write),
      useReqdocStore.subscribe(write),
      useAppStore.subscribe(write),
    ];
    return () => unsubscribe.forEach((stop) => stop());
  }, []);
}
