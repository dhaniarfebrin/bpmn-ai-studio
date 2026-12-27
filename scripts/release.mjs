// Bumps the version, or publishes the npm package.
//
//   bun run release:patch | release:minor | release:major
//       writes the new version to package.json, local/package.json and CHANGELOG.md; does not commit
//   bun run release:publish [--dry-run]
//       publishes local/ to npm; only from a clean `main` that equals origin/main, so npm never gets code GitHub lacks
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const PACKAGES = ['package.json', 'local/package.json'];
const CHANGELOG = 'CHANGELOG.md';
const UNRELEASED = /^## \[Unreleased\]$/m;
const UNRELEASED_LINK = /^(\[Unreleased\]: (.+\/compare\/)).*$/m;

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const versionIn = (file) => JSON.parse(readFileSync(file, 'utf8')).version;

function fail(message) {
  console.error(message);
  process.exit(1);
}

function bump(kind) {
  const current = versionIn('package.json');
  const [major, minor, patch] = current.split('.').map(Number);
  const next = { major: `${major + 1}.0.0`, minor: `${major}.${minor + 1}.0`, patch: `${major}.${minor}.${patch + 1}` }[kind];

  const changelog = readFileSync(CHANGELOG, 'utf8');
  if (!UNRELEASED.test(changelog)) fail(`${CHANGELOG} has no "## [Unreleased]" section. Describe the changes there first.`);
  if (!UNRELEASED_LINK.test(changelog)) fail(`${CHANGELOG} has no "[Unreleased]:" compare link at the bottom.`);

  for (const file of PACKAGES) {
    const text = readFileSync(file, 'utf8');
    if (!text.includes(`"version": "${current}"`)) fail(`${file} is not at ${current}. Nothing was changed.`);
  }
  for (const file of PACKAGES) {
    writeFileSync(file, readFileSync(file, 'utf8').replace(`"version": "${current}"`, `"version": "${next}"`));
  }
  const now = new Date();
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
  writeFileSync(
    CHANGELOG,
    changelog
      .replace(UNRELEASED, `## [${next}] — ${today}`)
      .replace(UNRELEASED_LINK, (_, _start, base) => `[Unreleased]: ${base}v${next}...HEAD\n[${next}]: ${base}v${current}...v${next}`),
  );
  console.log(`${current} -> ${next}. Next: commit "chore(release): v${next}", merge it to main, then run "bun run release:publish".`);
}

function publish(flags) {
  if (git('status', '--porcelain')) fail('There are uncommitted changes. Commit them first.');
  if (git('branch', '--show-current') !== 'main') fail('Switch to main first.');
  git('fetch', '--quiet', 'origin', 'main');
  if (git('rev-parse', 'HEAD') !== git('rev-parse', 'origin/main')) fail('main differs from origin/main. Pull or merge first.');
  console.log(`Publishing bpmn-ai-studio ${versionIn('local/package.json')}`);
  // npm runs "prepack" in local/package.json first: it builds the app and runs the server tests.
  process.exit(spawnSync('npm', ['publish', './local', '--access', 'public', ...flags], { stdio: 'inherit' }).status ?? 1);
}

const [command, ...flags] = process.argv.slice(2);
if (['patch', 'minor', 'major'].includes(command)) bump(command);
else if (command === 'publish') publish(flags);
else fail('Usage: node scripts/release.mjs patch|minor|major|publish');
