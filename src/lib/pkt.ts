/**
 * Pakistan Standard Time (Asia/Karachi, UTC+05:00, no DST) helpers.
 * Shared by the date-wise posts archive (server-side feed filters) and the
 * "time ago" displays on new content.
 *
 * All timestamps are stored as UTC timestamptz. User-facing *calendar dates*
 * (Today / Yesterday / a picked date) are Pakistan-local, so a PKT date must
 * be converted into UTC boundaries before it can filter the store — never
 * the other way round. PKT is a fixed +05:00 offset, so no tz database is
 * needed for the conversion itself.
 */

export const PKT_OFFSET_MS = 5 * 60 * 60 * 1000
export const PKT_IANA = 'Asia/Karachi'

/** YYYY-MM-DD for a moment in PKT (no timezone DB required). */
export function pktDateString(d: Date = new Date()): string {
  const pkt = new Date(d.getTime() + PKT_OFFSET_MS)
  const y = pkt.getUTCFullYear()
  const m = String(pkt.getUTCMonth() + 1).padStart(2, '0')
  const day = String(pkt.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** The PKT date N calendar days before today (0 = today, 1 = yesterday). */
export function pktDateDaysAgo(days: number, now: Date = new Date()): string {
  return pktDateString(new Date(now.getTime() - days * 24 * 60 * 60 * 1000))
}

/**
 * UTC [start, end) boundaries for a PKT calendar date.
 * "2026-12-10" → 2026-12-09T19:00:00Z .. 2026-12-10T19:00:00Z.
 * Returns null for malformed input (never guesses).
 */
export function pktDayRange(dateStr: string): { start: Date; end: Date } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null
  const startMs = Date.parse(`${dateStr}T00:00:00Z`)
  if (Number.isNaN(startMs)) return null
  const start = new Date(startMs - PKT_OFFSET_MS)
  const end = new Date(startMs - PKT_OFFSET_MS + 24 * 60 * 60 * 1000)
  return { start, end }
}

/** True when the PKT calendar date of `d` equals `dateStr`. */
export function isSamePktDay(d: Date, dateStr: string): boolean {
  return pktDateString(d) === dateStr
}

/** Server-side filter value: 'today' | 'yesterday' | explicit date. */
export type DateFilterValue = { kind: 'none' } | { kind: 'date'; date: string }

/** Parse a client date filter into a concrete PKT date string. */
export function parseDateFilter(
  raw: string | null | undefined,
  now: Date = new Date()
): DateFilterValue {
  const v = (raw ?? '').trim().toLowerCase()
  if (v === 'today') return { kind: 'date', date: pktDateString(now) }
  if (v === 'yesterday') return { kind: 'date', date: pktDateDaysAgo(1, now) }
  if (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && pktDayRange(v)) return { kind: 'date', date: v }
  return { kind: 'none' }
}

/** "2h ago" / "5m ago" style label from an ISO timestamp. */
export function timeAgo(iso: string, now: Date = new Date()): string {
  const ts = Date.parse(iso)
  if (Number.isNaN(ts)) return ''
  const s = Math.max(0, Math.floor((now.getTime() - ts) / 1000))
  if (s < 60) return 'just now'
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.floor(h / 24)
  if (d < 7) return `${d}d ago`
  return new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}
