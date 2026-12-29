import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DB_PROBE_TIMEOUT_MS,
  HealthProbeTimeoutError,
  SERVICE_NAME,
  livenessBody,
  readinessResponse,
  singleFlight,
  withTimeout,
} from './health.ts';
import { redactSecrets } from './redact.ts';

const STARTED_AT = Date.parse('2026-01-01T00:00:00.000Z');
const NOW = STARTED_AT + 42_000;

test('liveness reports the process without touching the database', () => {
  const body = livenessBody(STARTED_AT, NOW);

  assert.deepEqual(body, { status: 'ok', service: SERVICE_NAME, uptimeSeconds: 42 });
  assert.equal(JSON.stringify(body).includes('checks'), false);
});

test('readiness is 200 ok when the database answers', async () => {
  let probed = 0;
  const response = await readinessResponse({
    probe: async () => {
      probed += 1;
    },
    startedAt: STARTED_AT,
    now: () => NOW,
  });

  assert.equal(probed, 1);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, {
    status: 'ok',
    service: SERVICE_NAME,
    checks: { db: 'ok' },
    uptimeSeconds: 42,
  });
});

test('readiness is 503 unavailable when the database connection fails', async () => {
  const response = await readinessResponse({
    probe: async () => {
      throw new Error(`connect ECONNREFUSED 10.0.0.5:5432 password=hunter2`);
    },
    startedAt: STARTED_AT,
    now: () => NOW,
  });

  assert.equal(response.statusCode, 503);
  assert.deepEqual(response.body, {
    status: 'unavailable',
    service: SERVICE_NAME,
    checks: { db: 'down' },
    uptimeSeconds: 42,
  });
});

test('readiness is 503 when the probe hangs past the timeout', async () => {
  const started = Date.now();
  const response = await readinessResponse({
    probe: () => new Promise<void>(() => {}),
    startedAt: STARTED_AT,
    timeoutMs: 30,
    now: () => NOW,
  });

  assert.equal(response.statusCode, 503);
  assert.equal(response.body.checks?.db, 'down');
  assert.ok(Date.now() - started < 1000, 'timeout must bound the response');
  assert.equal(DB_PROBE_TIMEOUT_MS, 2000);
});

test('health responses never contain error text, hosts or credentials', async () => {
  const leaky = [
    'postgres://tesract_app:hunter2@10.0.0.5:5432/tesract',
    'password=hunter2',
    'getaddrinfo ENOTFOUND tesract-db.internal',
  ];

  for (const message of leaky) {
    const response = await readinessResponse({
      probe: async () => {
        throw new Error(message);
      },
      startedAt: STARTED_AT,
      now: () => NOW,
    });

    const serialized = JSON.stringify(response.body);
    for (const secret of ['hunter2', 'postgres://', 'password', '10.0.0.5', 'tesract-db.internal']) {
      assert.equal(serialized.includes(secret), false, `body leaked ${secret}`);
    }
    assert.equal(response.statusCode, 503);
  }
});

test('withTimeout rejects with a typed error and absorbs the late rejection', async () => {
  let lateReject: (error: Error) => void = () => {};
  const hanging = new Promise<void>((_resolve, reject) => {
    lateReject = reject;
  });

  await assert.rejects(() => withTimeout(hanging, 20), HealthProbeTimeoutError);
  lateReject(new Error('too late to matter'));

  await new Promise((resolve) => setTimeout(resolve, 20));
});

test('redactSecrets masks connection credentials but keeps diagnostics', () => {
  const url = redactSecrets('connect failed postgres://tesract_app:hunter2@10.0.0.5:5432/tesract');
  assert.equal(url.includes('hunter2'), false);
  assert.equal(url.includes('tesract_app'), false);
  assert.ok(url.includes('10.0.0.5'), 'host stays readable for operations');

  const assignment = redactSecrets('auth failed password=hunter2 pwd=s3cret;');
  assert.equal(assignment.includes('hunter2'), false);
  assert.equal(assignment.includes('s3cret'), false);

  assert.equal(redactSecrets(new Error('timeout exceeded')), 'timeout exceeded');
  assert.equal(redactSecrets(undefined), '');
});

test('singleFlight runs one probe for concurrent callers', async () => {
  let calls = 0;
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const probe = singleFlight(async () => {
    calls += 1;
    await gate;
    return calls;
  });

  const concurrent = [probe(), probe(), probe()];
  release();

  assert.deepEqual(await Promise.all(concurrent), [1, 1, 1]);
  assert.equal(calls, 1, 'the database must be probed once, not once per caller');

  await probe();
  assert.equal(calls, 2, 'a settled probe must not be reused forever');
});

test('singleFlight shares a failure with concurrent callers and then resets', async () => {
  let calls = 0;
  const probe = singleFlight(async () => {
    calls += 1;
    throw new Error('database down');
  });

  const results = await Promise.allSettled([probe(), probe()]);

  assert.equal(calls, 1);
  assert.deepEqual(
    results.map((result) => result.status),
    ['rejected', 'rejected'],
  );

  await assert.rejects(() => probe());
  assert.equal(calls, 2);
});
