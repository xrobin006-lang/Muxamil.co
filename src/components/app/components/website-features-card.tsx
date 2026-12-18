'use client'

import { GraduationCap, Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/stores/app-store'

/**
 * MUXAMIL LEARNING HUB — the ONE homepage entry card (spec §4).
 *
 * STRICT design requirements: the Dashboard shows only this single compact
 * section — no tutorial listings, no video thumbnails, no category grids.
 * The "Watch Tutorials →" action opens the existing dedicated library view.
 * Premium dark charcoal + purple accents; lightweight CSS animations only
 * (globals.css mux-* suite); prefers-reduced-motion honored.
 *
 * Spec text (exact): brand "MUXAMIL LEARNING HUB", heading "Explore
 * Muxamil.co", supporting "Discover powerful features, unlock hidden tools
 * and learn everything through easy video tutorials.", CTA "Watch Tutorials →".
 */
export function WebsiteFeaturesCard() {
  const navigate = useAppStore((s) => s.navigate)

  return (
    <section
      aria-label="Muxamil Learning Hub"
      className="mux-card-in group relative overflow-hidden rounded-2xl border border-violet-500/25 bg-[#14101f] shadow-lg shadow-violet-950/20 dark:shadow-violet-950/30"
    >
      {/* Ambient purple lighting — two slow aurora layers, decorative only */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="mux-hub-aurora-1 absolute -left-24 -top-32 h-64 w-64 rounded-full bg-violet-600/25 blur-3xl" />
        <div className="mux-hub-aurora-2 absolute -bottom-40 -right-20 h-72 w-72 rounded-full bg-fuchsia-600/20 blur-3xl" />
        {/* glass sheen */}
        <div className="absolute inset-0 bg-gradient-to-br from-white/[0.04] via-transparent to-transparent" />
      </div>

      {/* Animated border glow — a 1px inset light ring over the border */}
      <div
        aria-hidden="true"
        className="mux-border-glow pointer-events-none absolute inset-0 rounded-2xl opacity-60 [mask:linear-gradient(#fff_0_0)_content-box_exclude,linear-gradient(#fff_0_0)] p-px"
        style={{ WebkitMask: 'linear-gradient(#fff 0 0) content-box exclude, linear-gradient(#fff 0 0)', maskComposite: 'exclude' as never }}
      />

      <div className="relative grid grid-cols-[3rem_minmax(0,1fr)] items-center gap-x-3 gap-y-3 p-4 sm:grid-cols-[3.5rem_minmax(0,1fr)_auto] sm:gap-4 sm:p-6">
        {/* Play badge — gentle pulse + soft glow */}
        <span
          className="mux-play-pulse relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-fuchsia-600 text-white shadow-lg sm:h-14 sm:w-14"
          aria-hidden="true"
        >
          <Play className="ml-0.5 h-6 w-6" fill="currentColor" />
          <span className="absolute inset-0 rounded-2xl ring-1 ring-inset ring-white/25" aria-hidden="true" />
        </span>

        {/* Copy — exact spec wording, staggered entrance */}
        <div className="mux-rise-in min-w-0">
          <p className="mux-rise-in text-[10px] font-bold uppercase leading-tight tracking-[0.11em] text-violet-300/90 sm:text-[11px] sm:tracking-[0.14em]">
            Muxamil Learning Hub
          </p>
          <h3 className="mux-rise-in-2 mt-1 break-words text-base font-bold tracking-tight text-slate-50 sm:text-lg">
            Explore Muxamil.co
          </h3>
          <p className="mux-rise-in-3 mt-1 text-[13px] leading-5 text-slate-300/90 sm:text-sm sm:leading-relaxed">
            Discover powerful features, unlock hidden tools and learn everything through easy video tutorials.
          </p>
        </div>

        {/* CTA */}
        <Button
          onClick={() => navigate({ name: 'website-features' })}
          className="mux-rise-in-3 col-span-2 h-10 w-full justify-center whitespace-nowrap border-0 bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white shadow-lg shadow-violet-900/40 transition-all duration-200 hover:from-violet-500 hover:to-fuchsia-500 hover:shadow-violet-800/50 hover:elevation-sm active:scale-[0.98] sm:col-span-1 sm:w-auto sm:justify-self-end"
        >
          <GraduationCap className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Watch Tutorials
          <span aria-hidden="true" className="ml-1">→</span>
        </Button>
      </div>
    </section>
  )
}
