import type { ReactNode } from 'react'

export type RichTextSegment =
  | { type: 'text'; value: string }
  | { type: 'bold'; value: string }
  | { type: 'italic'; value: string }
  | { type: 'strike'; value: string }
  | { type: 'underline'; value: string }
  | { type: 'inlineCode'; value: string }
  | { type: 'codeBlock'; value: string }
  | { type: 'quote'; value: string }
  | { type: 'spoiler'; value: string }
  | { type: 'link'; value: string; href: string }

const URL_PATTERN = /https?:\/\/[^\s<>"')\]]+/gi

type Token = { start: number; end: number; type: RichTextSegment['type']; value: string; href?: string }

function pushText(parts: RichTextSegment[], value: string) {
  if (value) parts.push({ type: 'text', value })
}

function parseInline(input: string): RichTextSegment[] {
  const out: RichTextSegment[] = []
  const tokens: Token[] = []
  const protectedRanges: Array<[number, number]> = []
  let m: RegExpExecArray | null

  const codePattern = /`([^`\n]+)`/g
  while ((m = codePattern.exec(input))) {
    tokens.push({ start: m.index, end: m.index + m[0].length, type: 'inlineCode', value: m[1] })
    protectedRanges.push([m.index, m.index + m[0].length])
  }

  URL_PATTERN.lastIndex = 0
  while ((m = URL_PATTERN.exec(input))) {
    const start = m.index
    let raw = m[0].replace(/[.,!?;:]+$/, '')
    const end = start + raw.length
    if (raw && !protectedRanges.some(([a, b]) => start < b && end > a)) {
      tokens.push({ start, end, type: 'link', value: raw, href: raw })
      protectedRanges.push([start, end])
    }
  }

  const patterns: Array<{ re: RegExp; type: Token['type'] }> = [
    { re: /\*\*([^*\n][\s\S]*?[^*\n])\*\*/g, type: 'bold' },
    { re: /\*([^*\s](?:[^*\n]*?[^*\s])?)\*/g, type: 'bold' },
    { re: /__([^_\n][\s\S]*?[^_\n])__/g, type: 'bold' },
    { re: /_([^_\s](?:[^_\n]*?[^_\s])?)_/g, type: 'italic' },
    { re: /~~([^~\n][\s\S]*?[^~\n])~~/g, type: 'strike' },
    { re: /~([^~\s](?:[^~\n]*?[^~\s])?)~/g, type: 'strike' },
    { re: /<u>([^<>\n]+)<\/u>/gi, type: 'underline' },
    { re: /\|\|([^|\n]+)\|\|/g, type: 'spoiler' },
  ]

  for (const { re, type } of patterns) {
    re.lastIndex = 0
    while ((m = re.exec(input))) {
      const start = m.index
      const end = start + m[0].length
      if (protectedRanges.some(([a, b]) => start < b && end > a)) continue
      if ((type === 'italic' || type === 'bold') && input[start - 1] && /[\w@]/.test(input[start - 1])) continue
      if ((type === 'italic' || type === 'bold') && input[end] && /[\w@]/.test(input[end])) continue
      tokens.push({ start, end, type, value: m[1] })
    }
  }

  tokens.sort((a, b) => a.start - b.start || b.end - a.end)
  let cursor = 0
  for (const token of tokens) {
    if (token.start < cursor) continue
    pushText(out, input.slice(cursor, token.start))
    out.push({ type: token.type as RichTextSegment['type'], value: token.value, ...(token.href ? { href: token.href } : {}) } as RichTextSegment)
    cursor = token.end
  }
  pushText(out, input.slice(cursor))
  return out.length ? out : [{ type: 'text', value: input }]
}

/** Safe WhatsApp/Markdown-inspired parser. Returns React-safe segments, never HTML. */
export function parseRichText(input: string): RichTextSegment[] {
  const lines = input.replace(/\r\n?/g, '\n').split('\n')
  const result: RichTextSegment[] = []
  let codeLines: string[] | null = null
  let paragraph: string[] = []

  const flushParagraph = () => {
    if (!paragraph.length) return
    const raw = paragraph.join('\n')
    paragraph = []
    if (/^\s*>\s?/.test(raw)) {
      result.push({ type: 'quote', value: raw.split('\n').map((line) => line.replace(/^\s*>\s?/, '')).join('\n') })
    } else {
      const heading = raw.match(/^(#{1,3})\s+(.+)$/)
      if (heading) result.push({ type: 'bold', value: heading[2] })
      else if (/^\s*([-*_]\s*){3,}$/.test(raw)) result.push({ type: 'text', value: '────────' })
      else if (/^\s*[-*+]\s+/.test(raw)) result.push({ type: 'text', value: raw.replace(/^\s*[-*+]\s+/gm, '• ') })
      else result.push(...parseInline(raw))
    }
  }

  for (const line of lines) {
    if (/^\s*`{3,}/.test(line)) {
      flushParagraph()
      if (codeLines) {
        result.push({ type: 'codeBlock', value: codeLines.join('\n') })
        codeLines = null
      } else codeLines = []
      continue
    }
    if (codeLines) codeLines.push(line)
    else if (!line.trim()) {
      flushParagraph()
      pushText(result, '\n')
    } else paragraph.push(line)
  }
  flushParagraph()
  if (codeLines) result.push({ type: 'codeBlock', value: codeLines.join('\n') })
  return result
}

export function renderRichText(input: string): ReactNode[] {
  return parseRichText(input).map((part, index) => {
    const key = part.type + '-' + index
    switch (part.type) {
      case 'bold': return <strong key={key} className="font-bold">{part.value}</strong>
      case 'italic': return <em key={key}>{part.value}</em>
      case 'strike': return <del key={key}>{part.value}</del>
      case 'underline': return <u key={key}>{part.value}</u>
      case 'inlineCode': return <code key={key} className="rounded bg-muted/70 px-1 py-0.5 font-mono text-[0.92em]">{part.value}</code>
      case 'codeBlock': return <pre key={key} className="my-2 max-w-full overflow-x-auto rounded-lg bg-slate-950 p-3 text-xs leading-relaxed text-slate-100"><code>{part.value}</code></pre>
      case 'quote': return <blockquote key={key} className="my-1 border-l-2 border-current/40 pl-3 opacity-90">{renderRichText(part.value)}</blockquote>
      case 'spoiler': return <span key={key} className="rounded bg-foreground px-1 text-foreground transition-colors hover:bg-transparent hover:text-inherit" title="Spoiler — hover to reveal">{part.value}</span>
      case 'link': return <a key={key} href={part.href} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-2 hover:opacity-80">{part.value}</a>
      default: return <span key={key}>{part.value}</span>
    }
  })
}
