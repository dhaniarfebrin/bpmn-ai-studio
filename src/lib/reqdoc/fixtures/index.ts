import { getTemplate, listTemplates } from '@/features/chat/templates';
import { linkIssues } from '../../dmn/decisionLink';
import type { DmnProjection } from '../../dmn/dmnProject';
import { FormSpecSchema, type FormSpec } from '../../forms/formSpec';
import { validateForms } from '../../forms/formValidate';
import { RichGraph } from '../../richGraphSchema';
import type { ReqDocInput } from '../digest';
import type { DocLang } from '../model';
import leaveRich from './leave-rich.json';

/**
 * Inputs for tests and golden documents. `leave-rich.json` is the leave request with three forms,
 * one decision table, a timer boundary and an error boundary; the six chat templates are the bare
 * diagrams. Timestamps are fixed so a snapshot never changes with the clock.
 */

export const FIXED_TIME = '2026-11-02T09:30:00.000Z';

/** Ids of the six chat templates. */
export const TEMPLATE_IDS = listTemplates('en').map((t) => t.id);

/** A template diagram, no forms, no decisions, in the given language. */
export function templateInput(id: string, lang: DocLang): ReqDocInput {
  const graph = getTemplate(id, lang);
  graph.meta = { ...graph.meta, createdAt: FIXED_TIME, updatedAt: FIXED_TIME };
  return { graph, forms: {}, dmn: null, issues: { form: [], link: linkIssues(graph, []) } };
}

/** The rich leave request: diagram, forms and decision table, with the check results a caller would pass. */
export function richLeaveInput(): ReqDocInput {
  const graph = RichGraph.parse(leaveRich.graph);
  const forms: Record<string, FormSpec> = {};
  for (const [taskId, form] of Object.entries(leaveRich.forms))
    forms[taskId] = FormSpecSchema.parse(form);
  const dmn = leaveRich.dmn as DmnProjection;
  return {
    graph,
    forms,
    dmn,
    issues: { form: validateForms(Object.values(forms)), link: linkIssues(graph, dmn.decisions) },
  };
}
