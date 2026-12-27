import type { ExecutionTarget } from '../bpmnModdle';
import { applyDmnOps } from './dmnApply';
import { emptyDefinitions, serializeDmn } from './dmnModdle';
import type { DmnOp } from './dmnOps';
import { applyDmnTarget } from './dmnTarget';

/** DMN XML built from ops on an empty document, written for `target`. Throws when an op cannot be applied. */
export async function buildDmnXml(ops: DmnOp[], target: ExecutionTarget, name: string): Promise<string> {
  const definitions = emptyDefinitions(target, name);
  const result = applyDmnOps(definitions, ops);
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.text}`);
  return serializeDmn(applyDmnTarget(definitions, target));
}
