import { PrismaClient } from "@/generated/wg-prisma";

/**
 * Work Guideline Prisma client.
 *
 * The datasource URL comes from WORK_GUIDELINE_DATABASE_URL (Session Pooler
 * or Transaction Pooler of the SAME Supabase project as the main app — see
 * docs/WORK-GUIDELINE-INTEGRATION.md and docs/ENVIRONMENT.md).
 *
 * Two hardening measures below address the intermittent
 * "Internal server error. Please try again." previously seen on the public
 * Work Hub catalog endpoints (Work & Tutorials):
 *
 *  1. URL normalization — Supabase pooler URLs ride load balancers that
 *     aggressively terminate idle TCP connections. Connection-oriented
 *     parameters (connect_timeout, pool_timeout, socket_timeout) are
 *     appended when the operator has not set them, and a Transaction
 *     Pooler URL (port 6543) additionally gets pgbouncer=true (required
 *     for Prisma with server-side transaction-mode pooling).
 *  2. withWgRetry() — read-only handlers retry ONCE on transient
 *     connection-layer Prisma errors (P1001 unreachable, P1002 timed out,
 *     P1017 connection terminated — the classic idle-termination failure,
 *     P2024 pool timeout) before giving up. Never used for writes.
 */

function normalizeWgUrl(rawUrl: string): string {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return rawUrl // let Prisma surface the misconfiguration itself
  }
  const isSupabasePooler = /\.pooler\.supabase\.com$/i.test(url.hostname)
  const isTransactionPooler = isSupabasePooler && url.port === "6543"
  const params = url.searchParams
  // Transaction (server-side) pooling must disable prepared statements.
  if (isTransactionPooler && !params.has("pgbouncer")) params.set("pgbouncer", "true")
  // Fail fast instead of hanging when the pooler is momentarily unreachable.
  if (!params.has("connect_timeout")) params.set("connect_timeout", "10")
  if (!params.has("pool_timeout")) params.set("pool_timeout", "15")
  return url.toString()
}

const globalForWgPrisma = globalThis as unknown as { wgPrisma?: PrismaClient };

function createWgClient(): PrismaClient {
  const rawUrl = process.env.WORK_GUIDELINE_DATABASE_URL;
  if (!rawUrl) {
    // Fail with the exact, actionable message instead of a generic 500 —
    // this misconfiguration previously produced intermittent-looking
    // "Internal server error" responses on every Work Hub DB route.
    throw new Error(
      "[work-guideline] WORK_GUIDELINE_DATABASE_URL is not set. Add it (and WORK_GUIDELINE_DIRECT_URL) to the project root .env.local using the Supabase pooler URI of the existing Muxamil project — see docs/WORK-GUIDELINE-INTEGRATION.md.",
    );
  }
  return new PrismaClient({
    datasources: { db: { url: normalizeWgUrl(rawUrl) } },
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
}

/** The real client is cached on globalThis (dev hot-reload safe). */
function getWgClient(): PrismaClient {
  if (!globalForWgPrisma.wgPrisma) globalForWgPrisma.wgPrisma = createWgClient();
  return globalForWgPrisma.wgPrisma;
}

/**
 * Lazy client proxy: the connection is only attempted on first query, so a
 * missing/misconfigured environment variable surfaces as a catchable error
 * INSIDE route handlers (where handle() can answer with a clean 503) instead
 * of crashing the module graph and turning every Work Hub route — including
 * the public landing page — into an opaque 500.
 */
export const db: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop, receiver) {
    const client = getWgClient();
    const value = Reflect.get(client as object, prop, receiver);
    return typeof value === "function" ? value.bind(client) : value;
  },
});

// ---------------------------------------------------------------------------
// Transient-error retry (read-only handlers only)
// ---------------------------------------------------------------------------

/** Prisma connection-layer error codes that a single retry can recover from. */
const TRANSIENT_PRISMA_CODES = new Set(["P1001", "P1002", "P1017", "P2024"]);

/** Connection-layer failure messages (the generated client's engine errors
 *  often carry NO `code` property, so the class name + message are the
 *  reliable signals). */
const TRANSIENT_PRISMA_MESSAGES =
  /terminated unexpectedly|Connection terminated|Can't reach database server|Timed out fetching|Timed out during query execution/i;

export function isTransientPrismaError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: unknown; name?: unknown; message?: unknown };
  if (typeof e.code === "string" && TRANSIENT_PRISMA_CODES.has(e.code)) return true;
  if (typeof e.name === "string" && e.name === "PrismaClientInitializationError") return true;
  if (typeof e.message === "string" && TRANSIENT_PRISMA_MESSAGES.test(e.message)) return true;
  return false;
}

/**
 * Run a read-only Prisma query with ONE retry on a transient
 * connection-layer error. Idempotent GET handlers only — never wrap writes.
 * Re-throws the original error when the retry also fails.
 */
export async function withWgRetry<T>(fn: () => Promise<T>, retryDelayMs = 300): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    if (!isTransientPrismaError(err)) throw err
    await new Promise((r) => setTimeout(r, retryDelayMs))
    return fn()
  }
}
