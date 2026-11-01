import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { ExecutionTarget } from '../bpmnModdle';
import { type DmnElement, parseDmn } from './dmnModdle';
import { type DmnOp, DmnOpsSchema } from './dmnOps';

export const readFixture = (file: string) => readFileSync(path.resolve(__dirname, '../fixtures', file), 'utf8');

export async function loadFixture(file: string, target: ExecutionTarget = 'none'): Promise<DmnElement> {
  return (await parseDmn(readFixture(file), target)).definitions;
}

/** Ids `T_1`, `T_2`, ... so a test sees the same ids every run. */
export function counterIds(): { newId: (prefix: string) => string } {
  let n = 0;
  return { newId: () => String(++n) };
}

/** Parses ops through the schema, so a test writes them the way the model does. */
export function ops(...raw: Record<string, unknown>[]): DmnOp[] {
  return DmnOpsSchema.parse(raw);
}
