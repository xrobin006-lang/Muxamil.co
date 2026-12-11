'use client'

import { useState } from 'react'
import { CalendarDays, ChevronDown, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * Date-wise posts archive filter (spec Part 7).
 *
 * All/Today/Yesterday quick chips + a calendar date picker. Dates are
 * Pakistan-local (Asia/Karachi); the server converts the picked PKT date
 * into UTC boundaries — the browser's own timezone is never used.
 *
 * Value model: '' (all) | 'today' | 'yesterday' | 'YYYY-MM-DD' (picked).
 */

/** Today/yesterday in PKT without a timezone DB (PKT = UTC+05:00 fixed). */
function pktToday(offsetDays = 0): string {
  const pkt = new Date(Date.now() + 5 * 60 * 60 * 1000)
  pkt.setUTCDate(pkt.getUTCDate() - offsetDays)
  return pkt.toISOString().slice(0, 10)
}

export function PostsDateFilter({
  value,
  onChange,
}: {
  value: string
  onChange: (v: string) => void
}) {
  const today = pktToday(0)
  const minDate = '1990-01-01'

  const chip = (label: string, val: string, active: boolean) => (
    <button
      key={label}
      type="button"
      onClick={() => onChange(active ? '' : val)}
      aria-pressed={active}
      className={cn(
        'inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-medium transition-colors',
        active
          ? 'border-primary bg-primary text-primary-foreground hover:bg-primary/90'
          : 'border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground',
      )}
    >
      {label}
    </button>
  )

  const pickedDate = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter posts by date (Pakistan Standard Time)">
      {chip('All Posts', '', value === '')}
      {chip("Today's Posts", 'today', value === 'today')}
      {chip("Yesterday's Posts", 'yesterday', value === 'yesterday')}

      {/* Select Date — native date input styled as a chip */}
      <label
        className={cn(
          'inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-medium transition-colors',
          pickedDate
            ? 'border-primary bg-primary text-primary-foreground'
            : 'border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground',
        )}
      >
        <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
        {pickedDate ? `Posts of ${formatPicked(pickedDate)}` : 'Select Date'}
        <ChevronDown className="h-3 w-3" aria-hidden="true" />
        <input
          type="date"
          value={pickedDate ?? ''}
          min={minDate}
          max={today}
          onChange={(e) => {
            const v = e.target.value
            if (v) onChange(v)
          }}
          className="sr-only"
          aria-label="Pick a date (Pakistan calendar)"
        />
      </label>

      {/* Clear */}
      {value !== '' && (
        <Button
          variant="ghost"
          size="sm"
          className="h-9 gap-1 px-3 text-xs text-muted-foreground"
          onClick={() => onChange('')}
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          Clear filter
        </Button>
      )}

      {/* Hint while a historical filter is active */}
      {pickedDate && (
        <span className="text-[11px] text-muted-foreground">
          Showing posts published on this date (Pakistan time).
        </span>
      )}
    </div>
  )
}

function formatPicked(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00Z`)
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}
