import { PrismaClient } from "@/generated/wg-prisma";

/**
 * Vercel/serverless-safe Prisma client reuse.
 *
 * Work Hub uses Supabase PostgreSQL. When the runtime URL is Supabase's
 * Transaction Pooler (port 6543 / *.pooler.supabase.com), Prisma must use
 * PgBouncer-compatible mode and a small per-instance connection pool. Without
 * this, many route bundles/instances can exhaust the project's connection
 * limit and intermittently surface P2024/P1001 errors.
 */
const globalForWgPrisma = globalThis as unknown as { wgPrisma?: PrismaClient };

function runtimeDatabaseUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    const isSupabaseTransactionPooler =
      url.hostname.endsWith(".pooler.supabase.com") || url.port === "6543";

    if (isSupabaseTransactionPooler && !url.searchParams.has("pgbouncer")) {
      url.searchParams.set("pgbouncer", "true");
    }
    // Keep each serverless instance deliberately small. Operators can still
    // override these values in the connection string when their plan allows.
    // Keep each Vercel isolate to one PostgreSQL connection by default.
    // Small Supabase session pools can otherwise be exhausted by concurrent serverless instances.
    if (!url.searchParams.has("connection_limit")) {
      url.searchParams.set("connection_limit", "1");
    }
    if (!url.searchParams.has("pool_timeout")) url.searchParams.set("pool_timeout", "30");
    if (!url.searchParams.has("connect_timeout")) url.searchParams.set("connect_timeout", "10");
    return url.toString();
  } catch {
    // Let Prisma return its normal, actionable invalid-URL/configuration error.
    return raw;
  }
}

const databaseUrl = runtimeDatabaseUrl(process.env.WORK_GUIDELINE_DATABASE_URL);

export const db = globalForWgPrisma.wgPrisma ?? new PrismaClient({
  log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  ...(databaseUrl ? { datasourceUrl: databaseUrl } : {}),
});

// Cache in production too. Each serverless instance gets one client, not one
// client per route module import; local development benefits from HMR reuse.
globalForWgPrisma.wgPrisma = db;
