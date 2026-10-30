// Validates BPMN files without an engine: moddle parse (0 warnings), bpmnlint with
// bpmnlint-plugin-camunda-compat for the file's target and version, and the OMG BPMN 2.0
// XSD through xmllint when it is installed.
//
//   bun run validate:bpmn <file-or-folder>...     (runs through tsx; see package.json)
//
// Exit code is 1 when any file has an error: a parse failure or moddle warning, a lint
// report of category "error", or an XSD violation. Lint warnings are listed but do not fail.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import bpmnlint from 'bpmnlint';
import NodeResolver from 'bpmnlint/lib/resolver/node-resolver';
import { createModdle, detectTarget } from '../src/lib/bpmnModdle.ts';

const require = createRequire(import.meta.url);

// The OMG BPMN 2.0 XSD ships inside bpmn-moddle (MIT); no separate copy is kept here.
const XSD = join(dirname(require.resolve('bpmn-moddle/package.json')), 'resources/bpmn/xsd/BPMN20.xsd');

// Owner minimums. A version declared in `modeler:executionPlatformVersion` is used when it
// is at least this and the plugin has a config for it; otherwise the minimum applies.
const MIN_VERSION = { c7: [7, 20], c8: [8, 6] };
const CONFIG_PREFIX = { c7: 'camunda-platform', c8: 'camunda-cloud' };

const pluginConfigs = () => Object.keys(require('bpmnlint-plugin-camunda-compat').configs);

/** `[major, minor]` of `modeler:executionPlatformVersion` on the root element, if any. */
function declaredVersion(xml) {
  const root = /<(?:[\w.-]+:)?definitions\b[^>]*>/.exec(xml)?.[0] ?? '';
  const raw = /\b[\w.-]+:executionPlatformVersion\s*=\s*(["'])(.*?)\1/.exec(root)?.[2];
  const match = raw && /^(\d+)\.(\d+)/.exec(raw.trim());
  return match ? [Number(match[1]), Number(match[2])] : undefined;
}

/** bpmnlint `extends` list for a target, and a label for the report. */
export function lintConfigFor(target, xml) {
  if (target === 'none') return { extends: ['bpmnlint:recommended'], label: 'bpmnlint:recommended' };
  const [major, minMinor] = MIN_VERSION[target];
  const declared = declaredVersion(xml);
  const available = pluginConfigs();
  const name = (minor) => `${CONFIG_PREFIX[target]}-${major}-${minor}`;
  let minor = minMinor;
  if (declared && declared[0] === major && declared[1] > minMinor) {
    // Newest plugin config not above the declared version.
    const candidates = available
      .filter((c) => c.startsWith(`${CONFIG_PREFIX[target]}-${major}-`))
      .map((c) => Number(c.split('-').pop()))
      .filter((m) => m <= declared[1]);
    if (candidates.length > 0) minor = Math.max(...candidates);
  }
  const config = name(minor);
  return { extends: ['bpmnlint:recommended', `plugin:camunda-compat/${config}`], label: `recommended + camunda-compat/${config}` };
}

function xmllintAvailable() {
  const probe = spawnSync('xmllint', ['--version'], { encoding: 'utf8' });
  return !probe.error && existsSync(XSD);
}

/** `ok`, `fail` (with output) or `skipped` (no xmllint). */
function validateXsd(xml) {
  if (!xmllintAvailable()) return { status: 'skipped', output: 'xmllint not available' };
  const result = spawnSync('xmllint', ['--noout', '--schema', XSD, '-'], { input: xml, encoding: 'utf8' });
  if (result.status === 0) return { status: 'ok', output: '' };
  const lines = (result.stderr || '').split('\n').filter((l) => l && !/ fails to validate$/.test(l));
  return { status: 'fail', output: lines.join('\n') };
}

/**
 * Validates one BPMN XML string.
 * @param {string} xml
 * @param {{ xsd?: boolean }} [options]
 */
export async function validateBpmn(xml, { xsd = true } = {}) {
  const target = detectTarget(xml);
  const lintConfig = lintConfigFor(target, xml);
  const result = {
    target,
    config: lintConfig.label,
    parseError: undefined,
    moddleWarnings: [],
    lint: [],
    xsd: { status: 'skipped', output: '' },
  };

  let definitions;
  try {
    const parsed = await createModdle(target).fromXML(xml);
    definitions = parsed.rootElement;
    result.moddleWarnings = (parsed.warnings ?? []).map((w) => w.message.split('\n')[0]);
  } catch (error) {
    result.parseError = error instanceof Error ? error.message.split('\n')[0] : String(error);
    return result;
  }

  const linter = new bpmnlint.Linter({
    config: { extends: lintConfig.extends },
    resolver: new NodeResolver({ require }),
  });
  const reports = await linter.lint(definitions);
  for (const [rule, entries] of Object.entries(reports)) {
    for (const entry of entries) {
      result.lint.push({ rule, category: entry.category, id: entry.id, message: entry.message });
    }
  }
  result.lint.sort((a, b) => a.rule.localeCompare(b.rule) || String(a.id).localeCompare(String(b.id)));

  if (xsd) result.xsd = validateXsd(xml);
  return result;
}

/** Counts of lint reports per `rule` (category in the key, so a downgrade is visible). */
export function lintCounts(result) {
  const counts = {};
  for (const { rule, category } of result.lint) {
    const key = `${rule} [${category}]`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

export const errorsOf = (result) => [
  ...(result.parseError ? [`parse: ${result.parseError}`] : []),
  ...result.moddleWarnings.map((w) => `moddle: ${w}`),
  ...result.lint.filter((l) => l.category === 'error').map((l) => `lint ${l.rule} ${l.id}: ${l.message}`),
  ...(result.xsd.status === 'fail' ? [`xsd: ${result.xsd.output.split('\n')[0]}`] : []),
];

function collect(path) {
  const stat = statSync(path);
  if (!stat.isDirectory()) return [path];
  return readdirSync(path, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const child = join(path, entry.name);
      if (entry.isDirectory()) return collect(child);
      return entry.name.endsWith('.bpmn') ? [child] : [];
    });
}

async function main(args) {
  if (args.length === 0) {
    console.error('usage: validate-bpmn <file.bpmn|folder>...');
    return 2;
  }
  const files = args.flatMap((arg) => collect(resolve(arg)));
  if (files.length === 0) {
    console.error('no .bpmn files found');
    return 2;
  }
  let failed = 0;
  let warned = 0;
  for (const file of files) {
    const result = await validateBpmn(readFileSync(file, 'utf8'));
    const errors = errorsOf(result);
    const label = file.startsWith(process.cwd()) ? file.slice(process.cwd().length + 1) : file;
    console.log(`${errors.length > 0 ? 'FAIL' : 'ok  '} ${label}  [${result.target}; ${result.config}; xsd ${result.xsd.status}]`);
    for (const line of [...result.parseError ? [`parse: ${result.parseError}`] : [], ...result.moddleWarnings.map((w) => `moddle: ${w}`)]) console.log(`       error ${line}`);
    if (result.xsd.status === 'fail') console.log(`       error xsd: ${result.xsd.output.split('\n')[0]}`);
    const groups = new Map();
    for (const l of result.lint) {
      const key = `${l.category} ${l.rule}`;
      groups.set(key, [...(groups.get(key) ?? []), l]);
    }
    for (const [key, items] of groups) {
      const ids = items.slice(0, 3).map((i) => i.id).join(', ');
      console.log(`       ${key} x${items.length}: ${ids}${items.length > 3 ? ', ...' : ''} (${items[0].message})`);
    }
    const warnings = result.lint.filter((l) => l.category !== 'error');
    if (errors.length > 0) failed += 1;
    if (warnings.length > 0) warned += 1;
  }
  console.log(`\n${files.length} file(s): ${files.length - failed} ok, ${failed} with errors, ${warned} with lint warnings`);
  return failed > 0 ? 1 : 0;
}

if (process.argv[1] && basename(process.argv[1]) === basename(fileURLToPath(import.meta.url))) {
  process.exitCode = await main(process.argv.slice(2));
}

