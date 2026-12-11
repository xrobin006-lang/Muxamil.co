'use client'

import { cn } from '@/lib/utils'

/**
 * ProfileAvatarWithStatus — the ONE avatar-with-status-ring component
 * (spec §4.4). Wraps any avatar display with the WhatsApp-style ring:
 *
 *   • active unseen statuses  → animated gradient ring (brand emerald)
 *   • all statuses seen       → soft neutral ring
 *   • no active status        → plain avatar, no ring
 *
 * Ring logic lives ONLY here — never duplicated in other components. The
 * component is display-only: callers pass `hasStatus` + `allSeen` from the
 * status API (or `null` to render without ring logic, preserving existing
 * avatar behavior). Reduced-motion users get a static ring.
 */

const RING = {
  sm: 'p-[2px]',
  md: 'p-[2.5px]',
  lg: 'p-[3px]',
} as const

export function ProfileAvatarWithStatus({
  children,
  hasStatus = false,
  allSeen = false,
  size = 'md',
  className,
  onClick,
  ariaLabel,
}: {
  children: React.ReactNode
  /** True when the user has ≥1 active (unexpired) status. */
  hasStatus?: boolean | null
  /** True when the viewing user has seen every active status. */
  allSeen?: boolean
  size?: keyof typeof RING
  className?: string
  onClick?: () => void
  ariaLabel?: string
}) {
  const showRing = hasStatus === true
  const unseen = showRing && !allSeen

  if (!showRing) {
    return onClick ? (
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        className={cn('rounded-full transition-transform active:scale-95', className)}
      >
        {children}
      </button>
    ) : (
      <span className={className}>{children}</span>
    )
  }

  return (
    <span
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onClick()
              }
            }
          : undefined
      }
      aria-label={ariaLabel}
      className={cn(
        'relative inline-flex items-center justify-center rounded-full bg-gradient-to-tr from-emerald-500 via-teal-500 to-green-400 shadow-[0_0_0_1px_rgba(16,185,129,0.25)]',
        RING[size],
        onClick && 'cursor-pointer transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        unseen && 'status-ring-pulse',
        !unseen && 'opacity-90',
        className,
      )}
    >
      {children}
    </span>
  )
}
