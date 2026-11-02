import type { DmnProjection } from '@/lib/dmn/dmnProject';
import type { DmnIssue } from '@/lib/dmn/dmnValidate';
import type { EngineIssue } from '@/lib/engineLint/engineLint';
import { linkIssues } from '@/lib/dmn/decisionLink';
import { loadDmn } from '@/lib/dmn/dmnStorage';
import { checkForms } from '@/lib/forms/formConsistency';
import type { FormSpec } from '@/lib/forms/formSpec';
import type { ReqDocInput } from '@/lib/reqdoc/digest';
import type { DocLang } from '@/lib/reqdoc/model';
import type { RichGraph } from '@/lib/richGraphSchema';
import { contextFor } from '@/features/forms/taskRows';

/**
 * Gathers what `build` needs from the open diagram: the forms and the check results, and the stored
 * decisions as the DMN projection. dmn-moddle and the FEEL checks load here, on first use, never
 * with the main page.
 */
export async function assembleInput(
  graph: RichGraph,
  forms: Readonly<Record<string, FormSpec>>,
  lang: DocLang,
  engine: readonly EngineIssue[]
): Promise<ReqDocInput> {
  const ctx = contextFor(graph, lang);
  const formIssues = checkForms(Object.values(forms), ctx);

  let dmn: DmnProjection | null = null;
  let dmnIssues: DmnIssue[] = [];
  let dmnUnreadable = false;
  const record = loadDmn();
  if (record) {
    const target = graph.target ?? record.target;
    try {
      const [{ parseDmn }, { projectDmn }, { validateDmnXml }] = await Promise.all([
        import('@/lib/dmn/dmnModdle'),
        import('@/lib/dmn/dmnProject'),
        import('@/lib/dmn/dmnValidate'),
      ]);
      dmn = projectDmn((await parseDmn(record.xml, target)).definitions, target);
      dmnIssues = await validateDmnXml(record.xml, target);
    } catch {
      dmn = null;
      dmnUnreadable = true;
    }
  }

  return {
    graph,
    forms,
    dmn,
    issues: {
      form: formIssues,
      link: linkIssues(graph, dmn?.decisions ?? []),
      dmn: dmnIssues,
      engine,
      dmnUnreadable,
    },
  };
}
