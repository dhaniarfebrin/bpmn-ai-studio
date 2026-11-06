import { embedDecisions } from '@/lib/dmn/dmnEmbed';
import { loadDmn } from '@/lib/dmn/dmnStorage';
import { useDmnStore } from './dmnStore';

/** The BPMN with this diagram's stored decisions written into it; without a copy the file came with when there are none. Pending editor edits are saved first. */
export async function embedStoredDecisions(bpmnXml: string): Promise<string> {
  await useDmnStore.getState().api?.flush();
  const record = loadDmn();
  return embedDecisions(bpmnXml, record?.xml ?? null);
}
