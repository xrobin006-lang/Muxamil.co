/**
 * Subtitle format conversion — SRT → WebVTT (spec §14).
 *
 * The <track> element only accepts VTT. Admins may upload .srt (the common
 * export from every editor); conversion happens server-side here, so the
 * stored URL is always VTT. Pure string functions — no dependencies.
 *
 * SRT quirks handled: BOM, \r\n, numeric indices, comma millis (→ VTT dot),
 * HTML-ish tags kept as legal VTT cue text, missing trailing blank line.
 */

const TIME_RE = /^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/

function pad(n: number, len: number): string {
  return String(n).padStart(len, '0')
}

function msFragment(ms: string): string {
  // SRT uses millis (0-999, often 2 digits); VTT needs exactly 3 digits.
  return (ms + '000').slice(0, 3)
}

/** Convert one SRT file into a valid WebVTT document. Returns null when unparseable. */
export function srtToVtt(srt: string): string | null {
  const text = srt.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
  if (!text) return null

  const blocks = text.split(/\n{2,}/)
  const cues: string[] = []
  let sawTimecode = false

  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '')
    if (lines.length === 0) continue

    // First line may be a numeric index (SRT) — drop it. A line with no
    // digits and no '-->' that is followed by a timecode is an index; VTT
    // headers ('WEBVTT') are dropped too.
    let i = 0
    if (/^\d+$/.test(lines[0] ?? '')) i = 1
    if ((lines[i] ?? '').startsWith('WEBVTT')) i += 1
    if (i >= lines.length) continue

    const m = TIME_RE.exec(lines[i])
    if (!m) continue // not a cue block (e.g. stray header) — skip
    sawTimecode = true

    const start = `${pad(Number(m[1]), 2)}:${m[2]}:${m[3]}.${msFragment(m[4])}`
    const end = `${pad(Number(m[5]), 2)}:${m[6]}:${m[7]}.${msFragment(m[8])}`
    const body = lines.slice(i + 1).join('\n')
    if (!body) continue // cue with no text — not a real cue

    cues.push(`${start} --> ${end}\n${body}`)
  }

  if (!sawTimecode || cues.length === 0) return null
  return `WEBVTT\n\n${cues.join('\n\n')}\n`
}

/** Validate that an uploaded buffer really looks like a subtitle (VTT or SRT). */
export function looksLikeSubtitle(raw: string): boolean {
  const t = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
  if (!t || t.length > 512 * 1024) return false
  if (t.startsWith('WEBVTT')) return /\d{1,2}:\d{2}:\d{2}[.,]\d{1,3}\s*-->\s*\d{1,2}:\d{2}:\d{2}/.test(t)
  return TIME_RE.test(t) || /^\d+\s*\n/.test(t)
}

/** VTT is accepted as-is after shape validation. */
export function isVtt(raw: string): boolean {
  const t = raw.replace(/^\uFEFF/, '').trim()
  return t.startsWith('WEBVTT') && /-->/.test(t)
}
