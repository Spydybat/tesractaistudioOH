#!/usr/bin/env node
// Discovers every *.test.ts under src/ and runs it through the Node test
// runner via tsx. Fails loudly when no test file is found, because a glob that
// silently matches nothing reports a green run that proves nothing.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const TEST_ROOT = path.join(ROOT, 'src');

const files = [];
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(abs);
    else if (entry.name.endsWith('.test.ts')) files.push(abs);
  }
};

walk(TEST_ROOT);

if (files.length === 0) {
  console.error('No *.test.ts files found under src/. Refusing to report a passing run.');
  process.exit(1);
}

const tsxBin = path.join(
  ROOT,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'tsx.cmd' : 'tsx',
);
if (!existsSync(tsxBin)) {
  console.error('tsx is not installed. Run "npm ci" before "npm test".');
  process.exit(1);
}

files.sort();
const relative = files.map((file) => path.relative(ROOT, file));
console.log(`Running ${relative.length} test file(s):\n  ${relative.join('\n  ')}\n`);

const result = spawnSync(tsxBin, ['--test', ...relative], { stdio: 'inherit' });
process.exit(result.status ?? 1);
