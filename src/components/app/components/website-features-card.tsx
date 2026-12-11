'use client'

import { Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/stores/app-store'

/**
 * Website Features — the ONE homepage entry card (spec §5.2).
 *
 * STRICT design requirement: the Dashboard shows only this single compact
 * section — no tutorial listings, no video thumbnail collections, no
 * category grids. The "Watch Videos" action opens the dedicated library
 * view. Premium dark + brand accent styling consistent with the platform.
 */
export function WebsiteFeaturesCard() {
  const navigate = useAppStore((s) => s.navigate)

  return (
    <section
      aria-label="Website Features"
      className="relative overflow-hidden rounded-2xl border border-primary/20 bg-card p-5 shadow-sm sm:p-6"
    >
      {/* Subtle brand glow — decorative only */}
      <div
        className="pointer-events-none absolute -right-16 -top-20 h-52 w-52 rounded-full bg-primary/10 blur-3xl"
        aria-hidden="true"
      />
      <div className="relative flex flex-wrap items-center gap-4">
        {/* Icon */}
        <span className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <Play className="h-6 w-6" fill="currentColor" aria-hidden="true" />
          <span
            className="absolute inset-0 rounded-2xl ring-1 ring-inset ring-primary/20"
            aria-hidden="true"
          />
        </span>
        {/* Copy — exact spec wording */}
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-primary">Website Features</p>
          <h3 className="mt-0.5 text-base font-bold tracking-tight sm:text-lg">Explore Muxamil.co</h3>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Discover the platform, explore useful tools and learn how to make the most of Muxamil.co through professional video guides.
          </p>
        </div>
        {/* CTA */}
        <Button onClick={() => navigate({ name: 'website-features' })} className="shrink-0">
          <Play className="mr-1.5 h-4 w-4" fill="currentColor" aria-hidden="true" />
          Watch Videos
        </Button>
      </div>
    </section>
  )
}
