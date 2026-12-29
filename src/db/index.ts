import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';
import { buildPostgresPoolConfig, getServerConfig } from '../server/config.ts';
import { redactSecrets } from '../server/redact.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    // getServerConfig() validates SQL_* and throws before a pool exists, so a
    // misconfigured deployment fails at startup instead of on the first query.
    const config = getServerConfig();

    global._postgresPool = new Pool({
      ...buildPostgresPoolConfig(config),
      max: 10,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 15000,
      keepAlive: true,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', redactSecrets(err));
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });

/** Cheap connectivity check used by the readiness endpoint. */
export async function pingDatabase(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('SELECT 1');
  } finally {
    client.release();
  }
}
