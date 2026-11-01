import { decisionUsers } from '@/features/dmn/decisionUsage';
import { listDecisions } from '@/features/dmn/decisionCatalog';
import { currentDmnTarget, useDmnStore, type DmnSelected } from '@/features/dmn/dmnStore';
import { dmnChipLabel } from '@/features/dmn/dmnChips';
import { loadDmn } from '@/lib/dmn/dmnStorage';
import type { FormSpec } from '@/lib/forms/formSpec';
import type { RichGraph } from '@/lib/richGraphSchema';
import type { ChatDecisions } from './types';

// Variable names the forms define: the process variables a decision can read. Display fields only echo another task's.
function variableNames(forms: Readonly<Record<string, FormSpec>>): string[] {
  const keys = Object.values(forms).flatMap((form) => form.fields.filter((field) => field.kind !== 'display').map((field) => field.key));
  return [...new Set(keys)];
}

/**
 * The decisions as the chat call sees them, read when the request is sent: from storage after the workspace saved
 * its pending edits (the store lags the editor by a moment), like the forms. `picked` is the selection taken
 * before any await.
 */
export async function readDecisions(
  graph: RichGraph | null,
  picked: DmnSelected[],
  forms: Readonly<Record<string, FormSpec>>,
  diagramName: string,
): Promise<ChatDecisions> {
  await useDmnStore.getState().api?.flush();
  const xml = loadDmn()?.xml ?? null;
  const catalog = listDecisions(xml);
  return {
    xml,
    target: currentDmnTarget(),
    workspaceOpen: useDmnStore.getState().workspaceOpen,
    selectedIds: picked.map((item) => item.id),
    selectedLabels: picked.map(dmnChipLabel),
    names: catalog.map((decision) => decision.name || decision.id),
    usedBy: Object.fromEntries(catalog.map((decision) => [decision.id, decisionUsers(graph, decision.id).map((user) => user.name)])),
    variables: variableNames(forms),
    diagramName,
  };
}
