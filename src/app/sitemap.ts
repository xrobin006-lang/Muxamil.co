import type { MetadataRoute } from 'next'

/**
 * Sitemap for https://muxamil.co.
 *
 * The application exposes exactly two real, indexable HTML documents:
 *   1. `/`            — the Muxamil.co community application.
 *   2. `/work-guideline` — the Work Hub (rewards programs, tutorials,
 *      card rates and payout information).
 *
 * Everything else on the platform is either an API route (excluded — API
 * endpoints are not content pages, and robots.txt also disallows /api/), a
 * private/authenticated experience rendered client-side after sign-in
 * (feed, people, store, chat, DMs, orders, admin areas), or content living
 * behind in-page hash routes that are not separate URLs. None of those are
 * listed: a sitemap must contain only canonical, publicly accessible pages.
 *
 * lastModified is intentionally omitted rather than stamped with "now" —
 * an always-fresh timestamp is a false freshness signal for crawlers.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: 'https://muxamil.co/',
      changeFrequency: 'daily',
      priority: 1,
    },
    {
      url: 'https://muxamil.co/work-guideline',
      changeFrequency: 'daily',
      priority: 0.9,
    },
  ]
}
