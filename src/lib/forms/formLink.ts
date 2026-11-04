import { createModdle, type ExecutionTarget } from '../bpmnModdle';
import { PLACEHOLDER } from '../enginePlaceholders';
import { ncName } from './formJs';

/**
 * Writes the link from a User Task to its form into a COPY of the exported BPMN XML (never into the
 * graph or its `ext`, so a form save cannot overwrite what the user set on the task).
 * Camunda 8: `zeebe:formDefinition formId`. Camunda 7: `camunda:formRef` + `camunda:formRefBinding="latest"`.
 * A task that already has a form of its own (form key, form id, form ref, or a real external
 * reference) is left alone and listed; the C8 placeholder reference is replaced.
 */

/** The file name and the root `id` of the form of a task. */
export const formIdFor = (taskId: string): string => ncName(`Form_${taskId}`);

export interface LinkResult {
  xml: string;
  /** Tasks that now point at their form. */
  linked: { taskId: string; formId: string }[];
  /** Tasks whose own form link was kept, with what was found. */
  skipped: { taskId: string; reason: string }[];
}

// The slice of a moddle element this file uses; bpmn-moddle ships no useful types.
interface Node {
  $type: string;
  id?: string;
  $parent?: Node;
  values?: Node[];
  extensionElements?: Node;
  flowElements?: Node[];
  rootElements?: Node[];
  get(name: string): unknown;
  set(name: string, value: unknown): void;
}

const isBlank = (value: unknown) => typeof value !== 'string' || value.trim() === '';

function userTasks(node: Node, out: Node[]): Node[] {
  for (const child of node.rootElements ?? node.flowElements ?? []) {
    if (child.$type === 'bpmn:UserTask') out.push(child);
    if (child.flowElements) userTasks(child, out);
    else if (child.rootElements) userTasks(child, out);
  }
  return out;
}

export async function linkFormsInXml(
  xml: string,
  formTaskIds: ReadonlySet<string> | readonly string[],
  target: ExecutionTarget,
): Promise<LinkResult> {
  const wanted = new Set(formTaskIds);
  if (target === 'none' || wanted.size === 0) return { xml, linked: [], skipped: [] };
  const moddle = createModdle(target) as unknown as {
    fromXML(xml: string): Promise<{ rootElement: Node }>;
    toXML(element: Node, options: { format: boolean }): Promise<{ xml: string }>;
    create(type: string, attrs?: object): Node;
  };
  const { rootElement } = await moddle.fromXML(xml);
  const linked: LinkResult['linked'] = [];
  const skipped: LinkResult['skipped'] = [];
  for (const task of userTasks(rootElement, [])) {
    const taskId = task.id;
    if (!taskId || !wanted.has(taskId)) continue;
    const formId = formIdFor(taskId);
    if (target === 'c7') {
      const own = ['camunda:formKey', 'camunda:formRef'].find((name) => !isBlank(task.get(name)));
      if (own) {
        skipped.push({ taskId, reason: own.replace('camunda:', '') });
        continue;
      }
      task.set('camunda:formRef', formId);
      task.set('camunda:formRefBinding', 'latest');
    } else {
      const extension = task.extensionElements ?? moddle.create('bpmn:ExtensionElements', { values: [] });
      const values = extension.values ?? [];
      const old = values.find((v) => v.$type === 'zeebe:FormDefinition');
      if (old) {
        const reference = old.get('externalReference');
        const own = !isBlank(old.get('formKey')) ? 'formKey' : !isBlank(old.get('formId')) ? 'formId' : undefined;
        const real = !isBlank(reference) && reference !== PLACEHOLDER.c8.formReference;
        if (own || real) {
          skipped.push({ taskId, reason: own ?? 'externalReference' });
          continue;
        }
      }
      const definition = moddle.create('zeebe:FormDefinition', { formId });
      definition.$parent = extension;
      extension.values = [...values.filter((v) => v !== old), definition];
      if (!task.extensionElements) {
        extension.$parent = task;
        task.extensionElements = extension;
      }
    }
    linked.push({ taskId, formId });
  }
  if (linked.length === 0) return { xml, linked, skipped };
  const out = await moddle.toXML(rootElement, { format: true });
  return { xml: out.xml, linked, skipped };
}
