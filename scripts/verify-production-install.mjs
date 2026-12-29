#!/usr/bin/env node
/**
 * Gate for the production install path. Run after `npm ci --omit=dev`, so that a
 * dependency that only exists for development cannot quietly become a runtime
 * requirement again (that is exactly how `tsx` once went missing and how the
 * drizzle-kit advisory tree once reached production).
 *
 * Checks: the start script's loader is a declared dependency, the migration CLI
 * is absent from the production tree, the production audit is clean of blocking
 * severities, and the server boots from that install and answers health probes.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const PORT = 3210;
const READY_TIMEOUT_MS = 60_000;
const SECRET = 'ci-secret-value';
const BLOCKING_SEVERITIES = new Set(['high', 'critical']);
const SEVERITY_ORDER = ['info', 'low', 'moderate', 'high', 'critical'];

const failures = [];

const ok = (message) => console.log(`✔ ${message}`);
const bad = (message) => {
  console.error(`✖ ${message}`);
  failures.push(message);
};

const readPackageJson = () => JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

function checkDeclarations() {
  console.log('\nDeclared dependencies');
  const pkg = readPackageJson();
  const start = pkg.scripts?.start ?? '';

  if (/\btsx\b/.test(start)) {
    if (pkg.dependencies?.tsx) ok(`tsx is declared in dependencies (start: "${start}")`);
    else bad(`start script runs tsx but tsx is not in dependencies, so a production install cannot start the server`);
  } else {
    ok(`start script needs no dev tool ("${start}")`);
  }

  if (pkg.dependencies?.['drizzle-kit']) {
    bad('drizzle-kit is a runtime dependency; it is a migration CLI and must not ship in production');
  } else {
    ok('drizzle-kit is not a runtime dependency');
  }
}

function checkInstalledTree() {
  console.log('\nInstalled production tree');
  const tsxBin = path.join(ROOT, 'node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx');
  if (existsSync(tsxBin)) ok('tsx is installed and executable');
  else bad('tsx is missing from node_modules/.bin after a production install');

  if (existsSync(path.join(ROOT, 'node_modules', 'drizzle-kit'))) {
    bad('drizzle-kit is present in the production tree');
  } else {
    ok('drizzle-kit is absent from the production tree');
  }
}

function auditProduction() {
  console.log('\nProduction dependency audit (npm audit --omit=dev)');
  const result = spawnSync('npm', ['audit', '--omit=dev', '--json'], { cwd: ROOT, encoding: 'utf8' });

  let report;
  try {
    report = JSON.parse(result.stdout);
  } catch {
    bad(`npm audit produced no parseable report (exit ${result.status}); dev-only advisories cannot be separated this way`);
    return;
  }

  const counts = report.metadata?.vulnerabilities ?? {};
  console.log(`  totals: ${SEVERITY_ORDER.map((severity) => `${severity}=${counts[severity] ?? 0}`).join(' ')}`);
  console.log('  scope: production dependencies only; dev-only advisories are excluded from this count');

  const entries = Object.values(report.vulnerabilities ?? {});
  for (const entry of entries) {
    const urls = (entry.via ?? [])
      .filter((source) => typeof source === 'object')
      .map((source) => source.url)
      .filter(Boolean);
    const fix = entry.fixAvailable;
    console.log(
      `  - ${entry.name} [${entry.severity}] direct=${entry.isDirect === true}` +
        `${fix ? '' : ' no-fix'}${urls.length ? ` ${urls.join(' ')}` : ''}`,
    );
  }

  const blocking = entries.filter((entry) => BLOCKING_SEVERITIES.has(entry.severity));
  const reported = entries.filter((entry) => !BLOCKING_SEVERITIES.has(entry.severity));

  if (blocking.length > 0) {
    bad(`${blocking.length} high/critical production advisor${blocking.length === 1 ? 'y' : 'ies'} must be resolved before shipping`);
  } else if (reported.length > 0) {
    console.warn(
      `  ! ${reported.length} production advisor${reported.length === 1 ? 'y' : 'ies'} reported but not blocking ` +
        '(policy: high and critical block this job)',
    );
  } else {
    ok('no vulnerabilities in production dependencies');
  }
}

const waitForBody = async (url, timeoutMs) => {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
      return { status: response.status, body: await response.text() };
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw new Error(`server did not answer ${url} within ${timeoutMs}ms (${lastError?.message ?? 'no response'})`);
};

async function checkStartup() {
  console.log('\nStartup from the production install');
  const child = spawn('npm', ['start'], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(PORT),
      SQL_HOST: '127.0.0.1',
      SQL_PORT: '1',
      SQL_USER: 'ci',
      SQL_PASSWORD: SECRET,
      SQL_DB_NAME: 'ci',
    },
  });

  let log = '';
  child.stdout.on('data', (chunk) => (log += chunk));
  child.stderr.on('data', (chunk) => (log += chunk));

  const stop = () => {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      /* already gone */
    }
  };

  try {
    const live = await waitForBody(`http://127.0.0.1:${PORT}/api/health/live`, READY_TIMEOUT_MS);
    if (live.status === 200) ok(`liveness answered 200 (${live.body.trim()})`);
    else bad(`liveness answered ${live.status}, expected 200`);

    const ready = await waitForBody(`http://127.0.0.1:${PORT}/api/health`, READY_TIMEOUT_MS);
    const parsed = JSON.parse(ready.body);
    if (ready.status === 503 && parsed.checks?.db === 'down') {
      ok('readiness correctly reports 503 with db down when the database is unreachable');
    } else {
      bad(`readiness answered ${ready.status} ${ready.body.trim()}, expected 503 with checks.db=down`);
    }

    if (log.includes(SECRET)) bad('the database password appeared in the server log');
    else ok('the database password does not appear in the server log');
  } catch (error) {
    bad(error.message);
    if (log) console.error(log.trim().split('\n').slice(-15).join('\n'));
  } finally {
    stop();
  }
}

checkDeclarations();
checkInstalledTree();
auditProduction();
await checkStartup();

if (failures.length > 0) {
  console.error(`\n${failures.length} production-install check(s) failed:`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log('\nAll production-install checks passed.');
