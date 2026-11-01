// Validates DMN files without an engine: moddle parse (0 warnings) with the file's target,
// the app's own rules (structure, FEEL through @bpmn-io/feel-lint, engine rules per target), and
// the OMG DMN 1.3 XSD through xmllint when it is installed. DMN 1.1 and 1.2 files are migrated to
// 1.3 first, as the app does on import.
//
//   bun run validate:dmn <file-or-folder>...     (runs through tsx; see package.json)
//
// Exit code is 1 when any file has an error: a parse failure, a moddle warning, an XSD violation
// or an issue of severity "error". Warnings (engine rules, FEEL hints) are listed but do not fail.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrateDiagram } from '@bpmn-io/dmn-migrate';
import { detectDmnTarget } from '../src/lib/dmn/dmnTarget.ts';
import { validateDmnXml } from '../src/lib/dmn/dmnValidate.ts';

const require = createRequire(import.meta.url);

// The OMG DMN 1.3 XSD ships inside dmn-moddle (MIT); no separate copy is kept here.
const XSD = join(dirname(require.resolve('dmn-moddle/package.json')), 'resources/dmn/xsd/DMN13.xsd');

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
 * Validates one DMN XML string.
 * @param {string} xml
 * @param {{ xsd?: boolean }} [options]
 */
export async function validateDmnFile(xml, { xsd = true } = {}) {
  const target = detectDmnTarget(xml);
  const issues = await validateDmnXml(xml, target);
  let xsdResult = { status: 'skipped', output: '' };
  if (xsd) {
    try {
      xsdResult = validateXsd(await migrateDiagram(xml));
    } catch {
      // A file that cannot be migrated is already reported as a parse error.
    }
  }
  return { target, issues, xsd: xsdResult };
}

export const errorsOf = (result) => [
  ...result.issues.filter((i) => i.severity === 'error').map((i) => `${i.code}${i.ids.length ? ` ${i.ids.join(',')}` : ''}: ${i.text}`),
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
      return entry.name.endsWith('.dmn') ? [child] : [];
    });
}

async function main(args) {
  if (args.length === 0) {
    console.error('usage: validate-dmn <file.dmn|folder>...');
    return 2;
  }
  const files = args.flatMap((arg) => collect(resolve(arg)));
  if (files.length === 0) {
    console.error('no .dmn files found');
    return 2;
  }
  let failed = 0;
  let warned = 0;
  for (const file of files) {
    const result = await validateDmnFile(readFileSync(file, 'utf8'));
    const errors = errorsOf(result);
    const warnings = result.issues.filter((i) => i.severity === 'warning');
    const label = file.startsWith(process.cwd()) ? file.slice(process.cwd().length + 1) : file;
    console.log(`${errors.length > 0 ? 'FAIL' : 'ok  '} ${label}  [${result.target}; xsd ${result.xsd.status}]`);
    for (const line of errors) console.log(`       error ${line}`);
    for (const issue of warnings) console.log(`       warning ${issue.code}${issue.ids.length ? ` ${issue.ids.join(',')}` : ''}: ${issue.text}`);
    if (errors.length > 0) failed += 1;
    if (warnings.length > 0) warned += 1;
  }
  console.log(`\n${files.length} file(s): ${files.length - failed} ok, ${failed} with errors, ${warned} with warnings`);
  return failed > 0 ? 1 : 0;
}

if (process.argv[1] && basename(process.argv[1]) === basename(fileURLToPath(import.meta.url))) {
  process.exitCode = await main(process.argv.slice(2));
}
