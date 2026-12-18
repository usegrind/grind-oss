#!/usr/bin/env node
// Only operate on this checkout. A workspace can contain personal documents.
import { existsSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2);
const usage = 'npm run setup -- [--dry] [--skip-test] [--skip-browser] [--link-skills]';
if (args.includes('--help') || args.includes('-h')) {
  console.log(usage);
  process.exit(0);
}
if (args.some(a => !['--here', '--skip-test', '--skip-browser', '--link-skills', '--dry'].includes(a))) {
  console.error(usage);
  process.exit(2);
}
if (Number(process.versions.node.split('.')[0]) < 20) {
  console.error('Use Node.js 20 or newer.');
  process.exit(2);
}
const dry = args.includes('--dry');
function run(command, ...params) {
  console.log(dry ? 'Would run' : 'Running', command, ...params);
  if (dry) return;
  const result = spawnSync(command, params, { cwd: root, stdio: 'inherit' });
  if (result.error) console.error(result.error.message);
  if (result.status !== 0) process.exit(result.status || 1);
}
const link = args.includes('--link-skills');
if (link && !dry) run('sh', 'kit/install.sh', '--dry');
run('npm', 'ci', '--ignore-scripts', '--no-fund', '--no-audit');
if (!args.includes('--skip-browser')) run(process.execPath, 'node_modules/playwright/cli.js', 'install', 'chromium');
const profile = path.join(root, 'profile');
if (existsSync(profile) && readdirSync(profile).length) console.log('Keeping the existing profile.');
else run(process.execPath, 'kit/onboarding/onboard.mjs', '--workspace', '.', '--init');
if (!args.includes('--skip-test')) run(process.execPath, 'kit/tests/persona-test.mjs');
if (link) run('sh', 'kit/install.sh');
if (!dry) console.log('Setup complete. See ONBOARDING.md for the first session.');
