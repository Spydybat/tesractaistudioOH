import dotenv from 'dotenv';
import type { PoolConfig } from 'pg';
import { z } from 'zod';

// dotenv must run while this module is evaluated: every module that needs
// configuration (the connection pool included) imports it, so the import order
// of the entrypoint cannot leave SQL_* unset at pool construction time.
dotenv.config();

export interface SqlConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  ssl: boolean;
}

export interface ServerConfig {
  nodeEnv: string;
  isProd: boolean;
  port: number;
  sql: SqlConfig;
}

export class EnvValidationError extends Error {
  readonly issues: string[];

  constructor(issues: string[]) {
    super(`Invalid environment configuration:\n${issues.map((issue) => `  - ${issue}`).join('\n')}`);
    this.name = 'EnvValidationError';
    this.issues = issues;
  }
}

const requiredString = z.string({ error: 'required' }).trim().min(1, 'must not be empty');

const port = (fallback: number) =>
  z.coerce
    .number({ error: 'must be a number' })
    .int('must be a whole number')
    .min(1, 'must be between 1 and 65535')
    .max(65535, 'must be between 1 and 65535')
    .default(fallback);

const envSchema = z.object({
  NODE_ENV: z.string().trim().optional(),
  PORT: port(3000),
  SQL_HOST: requiredString,
  SQL_PORT: port(5432),
  SQL_USER: requiredString,
  SQL_PASSWORD: z.string().optional(),
  SQL_DB_NAME: requiredString,
  SQL_SSL: z
    .string()
    .trim()
    .toLowerCase()
    .optional()
    .transform((value) => value === 'true' || value === '1'),
});

export type RawEnv = Record<string, string | undefined>;

/**
 * Validates raw environment values. Messages name the offending variable and
 * the reason, never the value, so a rejected startup cannot leak credentials
 * into logs or CI output.
 */
export function parseServerEnv(env: RawEnv): ServerConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(
      (issue) => `${issue.path.join('.') || 'ENV'}: ${issue.message}`,
    );
    throw new EnvValidationError(issues);
  }

  const nodeEnv = parsed.data.NODE_ENV ?? 'development';
  return {
    nodeEnv,
    isProd: nodeEnv === 'production',
    port: parsed.data.PORT,
    sql: {
      host: parsed.data.SQL_HOST,
      port: parsed.data.SQL_PORT,
      user: parsed.data.SQL_USER,
      password: parsed.data.SQL_PASSWORD ?? '',
      database: parsed.data.SQL_DB_NAME,
      ssl: parsed.data.SQL_SSL,
    },
  };
}

/** Maps validated configuration onto node-postgres, so the pool never reads process.env itself. */
export function buildPostgresPoolConfig(config: ServerConfig): PoolConfig {
  return {
    host: config.sql.host,
    port: config.sql.port,
    user: config.sql.user,
    password: config.sql.password === '' ? undefined : config.sql.password,
    database: config.sql.database,
    ssl: config.sql.ssl ? { rejectUnauthorized: false } : undefined,
  };
}

let cached: ServerConfig | undefined;

export function getServerConfig(env: RawEnv = process.env): ServerConfig {
  if (!cached) cached = parseServerEnv(env);
  return cached;
}

export function resetServerConfigCache(): void {
  cached = undefined;
}
