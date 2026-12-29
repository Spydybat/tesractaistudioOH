export const SERVICE_NAME = 'tesract';
export const DB_PROBE_TIMEOUT_MS = 2000;

export interface HealthBody {
  status: 'ok' | 'unavailable';
  service: string;
  checks?: { db: 'ok' | 'down' };
  uptimeSeconds: number;
}

export interface HealthResponse {
  statusCode: 200 | 503;
  body: HealthBody;
}

export class HealthProbeTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Health probe exceeded ${timeoutMs}ms`);
    this.name = 'HealthProbeTimeoutError';
  }
}

/**
 * Bounds a probe so a hung database cannot hang the health endpoint. The losing
 * promise is observed, so a late rejection cannot surface as an unhandled one.
 */
export function withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new HealthProbeTimeoutError(timeoutMs)), timeoutMs);
  });

  work.catch(() => undefined);

  return Promise.race([work, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/**
 * Collapses concurrent calls into one in-flight run. Health probes are driven by
 * external monitors, so without this every probe of a stalled database opens its
 * own pending connection and competes with real traffic for the same pool.
 */
export function singleFlight<T>(work: () => Promise<T>): () => Promise<T> {
  let inflight: Promise<T> | undefined;

  return () => {
    if (!inflight) {
      inflight = Promise.resolve()
        .then(work)
        .finally(() => {
          inflight = undefined;
        });
    }
    return inflight;
  };
}

const uptimeSeconds = (startedAt: number, now: number): number =>
  Math.max(0, Math.floor((now - startedAt) / 1000));

/** Liveness answers "is the process up" and must not depend on the database. */
export function livenessBody(startedAt: number, now: number = Date.now()): HealthBody {
  return {
    status: 'ok',
    service: SERVICE_NAME,
    uptimeSeconds: uptimeSeconds(startedAt, now),
  };
}

/**
 * Readiness answers "can we serve traffic", which requires the database. The
 * failure body deliberately carries no error text, host, or credentials.
 */
export async function readinessResponse(options: {
  probe: () => Promise<void>;
  startedAt: number;
  timeoutMs?: number;
  now?: () => number;
}): Promise<HealthResponse> {
  const { probe, startedAt, timeoutMs = DB_PROBE_TIMEOUT_MS, now = Date.now } = options;

  try {
    await withTimeout(probe(), timeoutMs);
    return {
      statusCode: 200,
      body: {
        status: 'ok',
        service: SERVICE_NAME,
        checks: { db: 'ok' },
        uptimeSeconds: uptimeSeconds(startedAt, now()),
      },
    };
  } catch {
    return {
      statusCode: 503,
      body: {
        status: 'unavailable',
        service: SERVICE_NAME,
        checks: { db: 'down' },
        uptimeSeconds: uptimeSeconds(startedAt, now()),
      },
    };
  }
}
