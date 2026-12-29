import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EnvValidationError,
  buildPostgresPoolConfig,
  getServerConfig,
  parseServerEnv,
  resetServerConfigCache,
  type RawEnv,
} from './config.ts';

const SECRET = 'pa55w0rd-should-never-appear';

const validEnv: RawEnv = {
  SQL_HOST: 'tesract-db.internal',
  SQL_USER: 'tesract_app',
  SQL_PASSWORD: SECRET,
  SQL_DB_NAME: 'tesract',
};

const issuesFor = (env: RawEnv): string[] => {
  try {
    parseServerEnv(env);
  } catch (error) {
    assert.ok(error instanceof EnvValidationError, 'expected EnvValidationError');
    return error.issues;
  }
  assert.fail('expected parseServerEnv to reject');
};

test('parses a valid environment and applies documented defaults', () => {
  const config = parseServerEnv(validEnv);

  assert.equal(config.sql.host, 'tesract-db.internal');
  assert.equal(config.sql.user, 'tesract_app');
  assert.equal(config.sql.database, 'tesract');
  assert.equal(config.sql.password, SECRET);
  assert.equal(config.sql.port, 5432);
  assert.equal(config.sql.ssl, false);
  assert.equal(config.port, 3000);
  assert.equal(config.nodeEnv, 'development');
  assert.equal(config.isProd, false);
});

test('honours SQL_PORT, SQL_SSL, PORT and NODE_ENV', () => {
  const config = parseServerEnv({
    ...validEnv,
    SQL_PORT: '6543',
    SQL_SSL: 'true',
    PORT: '8080',
    NODE_ENV: 'production',
  });

  assert.equal(config.sql.port, 6543);
  assert.equal(config.sql.ssl, true);
  assert.equal(config.port, 8080);
  assert.equal(config.nodeEnv, 'production');
  assert.equal(config.isProd, true);
});

test('treats SQL_SSL as off unless explicitly enabled', () => {
  for (const value of [undefined, '', 'false', '0', 'no']) {
    assert.equal(parseServerEnv({ ...validEnv, SQL_SSL: value }).sql.ssl, false, String(value));
  }
  for (const value of ['true', 'TRUE', '1']) {
    assert.equal(parseServerEnv({ ...validEnv, SQL_SSL: value }).sql.ssl, true, value);
  }
});

test('reports every missing required variable by name', () => {
  const issues = issuesFor({});

  assert.deepEqual(issues.sort(), [
    'SQL_DB_NAME: required',
    'SQL_HOST: required',
    'SQL_USER: required',
  ]);
});

test('rejects present-but-empty required variables', () => {
  const issues = issuesFor({ ...validEnv, SQL_HOST: '   ' });
  assert.deepEqual(issues, ['SQL_HOST: must not be empty']);
});

test('rejects unusable ports', () => {
  assert.deepEqual(issuesFor({ ...validEnv, SQL_PORT: 'not-a-port' }), [
    'SQL_PORT: must be a number',
  ]);
  assert.deepEqual(issuesFor({ ...validEnv, SQL_PORT: '70000' }), [
    'SQL_PORT: must be between 1 and 65535',
  ]);
  assert.deepEqual(issuesFor({ ...validEnv, PORT: '0' }), ['PORT: must be between 1 and 65535']);
});

test('validation messages never contain the configured secret', () => {
  const scenarios: RawEnv[] = [
    { ...validEnv, SQL_PORT: 'bad' },
    { ...validEnv, SQL_HOST: '' },
    { ...validEnv, SQL_DB_NAME: '' },
  ];

  for (const env of scenarios) {
    const error = (() => {
      try {
        parseServerEnv(env);
      } catch (thrown) {
        return thrown as EnvValidationError;
      }
      assert.fail('expected failure');
    })();

    assert.ok(!error.message.includes(SECRET), 'message leaked SQL_PASSWORD');
    assert.ok(!error.message.includes(validEnv.SQL_USER as string), 'message leaked SQL_USER');
    assert.ok(!error.message.includes(validEnv.SQL_HOST as string), 'message leaked SQL_HOST');
  }
});

test('builds the pool config from SQL_* and nothing else', () => {
  const poolConfig = buildPostgresPoolConfig(
    parseServerEnv({ ...validEnv, SQL_PORT: '6543', SQL_SSL: 'true' }),
  );

  assert.deepEqual(poolConfig, {
    host: 'tesract-db.internal',
    port: 6543,
    user: 'tesract_app',
    password: SECRET,
    database: 'tesract',
    ssl: { rejectUnauthorized: false },
  });
});

test('omits ssl and empty passwords so passwordless and non-TLS setups keep working', () => {
  const poolConfig = buildPostgresPoolConfig(parseServerEnv({ ...validEnv, SQL_PASSWORD: '' }));

  assert.equal(poolConfig.password, undefined);
  assert.equal(poolConfig.ssl, undefined);
  assert.equal(poolConfig.port, 5432);
});

test('validates once per process and can be reset between runs', () => {
  resetServerConfigCache();
  const first = getServerConfig(validEnv);
  const cached = getServerConfig({ SQL_HOST: 'ignored-once-cached' });

  assert.equal(first.sql.host, 'tesract-db.internal');
  assert.equal(cached.sql.host, 'tesract-db.internal');

  resetServerConfigCache();
  const reloaded = getServerConfig({ ...validEnv, SQL_HOST: 'second-host' });

  assert.equal(reloaded.sql.host, 'second-host');
  resetServerConfigCache();
});
