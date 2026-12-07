// Tiny in-process TTL cache for PUBLIC Work Hub catalog endpoints
// (programs list, card-rates list, site settings payload).
//
// Why: these endpoints are public, database-backed, and served with
// Cache-Control: no-store (correct for private API JSON), which meant every
// page view, preview fetch and crawler hit re-ran the Prisma queries. Under a
// burst (a crawler, a shared link, a refresh loop) this exhausted the
// connection pool and produced the intermittent "Internal server error.
// Please try again." on the Work & Tutorials page. A short 15s in-process
// cache absorbs bursts while admin edits still appear within seconds.
// Single-process deployment (documented architecture) — no external cache.

type Entry = { value: unknown; expiresAt: number };

const CACHE = new Map<string, Entry>();
const MAX_KEYS = 64;

/** Serve `loader()`'s result from the in-process cache when fresh. */
export async function publicCached<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = CACHE.get(key);
  if (hit && hit.expiresAt > now) return hit.value as T;
  const value = await loader();
  if (CACHE.size >= MAX_KEYS) CACHE.clear();
  CACHE.set(key, { value, expiresAt: now + ttlMs });
  return value;
}

/** Drop cached entries (called by admin write paths when cheap). */
export function invalidatePublicCache(prefix?: string): void {
  if (!prefix) {
    CACHE.clear();
    return;
  }
  for (const key of CACHE.keys()) {
    if (key.startsWith(prefix)) CACHE.delete(key);
  }
}
