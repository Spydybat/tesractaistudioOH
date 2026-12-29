import test from 'node:test';
import assert from 'node:assert/strict';
import { readinessResponse } from '../server/health.ts';

// Exercises the real pool against an unreachable port. 127.0.0.1:1 is refused
// on every platform, so this stays deterministic and needs no database server.
process.env.SQL_HOST = '127.0.0.1';
process.env.SQL_PORT = '1';
process.env.SQL_USER = 'tesract_probe';
process.env.SQL_PASSWORD = 'probe-secret-value';
process.env.SQL_DB_NAME = 'tesract_probe';

const { pingDatabase } = await import('./index.ts');

test('pingDatabase rejects when PostgreSQL is unreachable', async () => {
  await assert.rejects(() => pingDatabase());
});

test('readiness reports 503 and leaks nothing when PostgreSQL is unreachable', async () => {
  const { statusCode, body } = await readinessResponse({
    probe: pingDatabase,
    startedAt: Date.now(),
    timeoutMs: 1500,
  });

  assert.equal(statusCode, 503);
  assert.deepEqual(body.checks, { db: 'down' });

  const serialized = JSON.stringify(body);
  for (const secret of ['probe-secret-value', '127.0.0.1', 'ECONNREFUSED', 'postgres://']) {
    assert.equal(serialized.includes(secret), false, `body leaked ${secret}`);
  }
});
