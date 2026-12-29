import test from 'node:test';
import assert from 'node:assert/strict';
import { readinessResponse } from '../server/health.ts';

// Runs only when a disposable PostgreSQL is provided, for example:
//   TESRACT_TEST_SQL_HOST=127.0.0.1 TESRACT_TEST_SQL_PORT=55432 \
//   TESRACT_TEST_SQL_USER=tesract TESRACT_TEST_SQL_PASSWORD=secret \
//   TESRACT_TEST_SQL_DB_NAME=tesract npm test
const host = process.env.TESRACT_TEST_SQL_HOST;

const required = {
  SQL_HOST: host,
  SQL_PORT: process.env.TESRACT_TEST_SQL_PORT,
  SQL_USER: process.env.TESRACT_TEST_SQL_USER,
  SQL_PASSWORD: process.env.TESRACT_TEST_SQL_PASSWORD,
  SQL_DB_NAME: process.env.TESRACT_TEST_SQL_DB_NAME,
};

const configured = Object.values(required).every((value) => Boolean(value));

test(
  'pingDatabase succeeds and readiness is 200 against a live PostgreSQL',
  { skip: configured ? false : 'TESRACT_TEST_SQL_* not set; no live database to probe' },
  async () => {
    Object.assign(process.env, required);

    const { pingDatabase } = await import('./index.ts');
    await pingDatabase();

    const { statusCode, body } = await readinessResponse({
      probe: pingDatabase,
      startedAt: Date.now(),
      timeoutMs: 5000,
    });

    assert.equal(statusCode, 200);
    assert.deepEqual(body.checks, { db: 'ok' });
    assert.equal(body.status, 'ok');

    const serialized = JSON.stringify(body);
    assert.equal(serialized.includes(String(required.SQL_PASSWORD)), false);
    assert.equal(serialized.includes(String(host)), false);
  },
);
