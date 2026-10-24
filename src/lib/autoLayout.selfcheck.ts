// @ts-expect-error - bpmn-moddle 10 ships no type declarations
import { BpmnModdle } from 'bpmn-moddle';
import { readFileSync } from 'node:fs';
import { autoLayoutXml } from './autoLayout';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`autoLayout selfcheck FAIL: ${msg}`);
}

const moddle = new BpmnModdle();

const fixtures = {
  twoPool: { file: 'twoPool.bpmn', quiet: false },
  rich: { file: 'rich.bpmn', quiet: false },
  artifacts: { file: 'artifacts.bpmn', quiet: true },
  twoPoolDetached: { file: 'two-pool-detached.bpmn', quiet: true },
  link: { file: 'link.bpmn', quiet: true },
};

for (const [name, { file, quiet }] of Object.entries(fixtures)) {
  const xml = readFileSync(new URL(`./fixtures/${file}`, import.meta.url), 'utf8');
  const result = await autoLayoutXml(xml);
  assert(result.ok, `${name}: layout failed — ${result.ok ? '' : result.error}`);
  if (!result.ok) throw new Error('unreachable');
  assert(result.xml.trim().length > 0, `${name}: empty xml`);
  assert(Array.isArray(result.warnings), `${name}: warnings is not an array`);
  for (const warning of result.warnings) {
    assert(typeof warning === 'string', `${name}: non-string warning ${JSON.stringify(warning)}`);
  }
  if (quiet) {
    assert(result.warnings.length === 0, `${name}: expected no warnings, got ${JSON.stringify(result.warnings)}`);
  }
  try {
    const parsed = await moddle.fromXML(result.xml);
    assert(parsed.rootElement?.$type === 'bpmn:Definitions', `${name}: output does not re-parse`);
  } catch (err) {
    throw new Error(
      `autoLayout selfcheck FAIL: ${name}: output does not re-parse — ${err instanceof Error ? err.message : String(err)}`,
      { cause: err },
    );
  }
}

const invalid = await autoLayoutXml(
  '<?xml version="1.0" encoding="UTF-8"?>' +
    '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D" targetNamespace="http://bpmn.io/schema/bpmn">' +
    '<bpmn:process id="P"><bpmn:notAThing id="X" /></bpmn:process></bpmn:definitions>',
);
assert(!invalid.ok, 'invalid XML should return ok: false');

console.log('autoLayout selfcheck PASS');
