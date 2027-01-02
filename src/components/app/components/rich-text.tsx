'use client'

import React from 'react'

type InlineKind = 'bold' | 'italic' | 'strike' | 'underline' | 'highlight' | 'spoiler' | 'code'
type Token = { kind: InlineKind | 'text'; value: string }

const INLINE_RULES: Array<{ kind: InlineKind; pattern: RegExp }> = [
  { kind: 'code', pattern: /`([^`\n]+)`/g },
  { kind: 'bold', pattern: /\*([^*\n]+)\*/g },
  { kind: 'italic', pattern: /(^|[^_])_([^_\n]+)_(?!_)/g },
  { kind: 'strike', pattern: /~([^~\n]+)~/g },
  { kind: 'underline', pattern: /__([^_\n]+)__/g },
  { kind: 'highlight', pattern: /==([^=\n]+)==/g },
  { kind: 'spoiler', pattern: /\|\|([^|\n]+)\|\|/g },
]

function tokenizeInline(input: string): Token[] {
  const matches: Array<{ start: number; end: number; kind: InlineKind; value: string }> = []
  for (const rule of INLINE_RULES) {
    rule.pattern.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = rule.pattern.exec(input))) {
      const value = match[2] ?? match[1]
      const start = match[0].startsWith('_') && match[1] ? match.index + match[1].length : match.index
      const end = match.index + match[0].length
      if (!value || matches.some((m) => start < m.end && end > m.start)) continue
      matches.push({ start, end, kind: rule.kind, value })
    }
  }
  matches.sort((a, b) => a.start - b.start)
  const out: Token[] = []
  let cursor = 0
  for (const m of matches) {
    if (m.start < cursor) continue
    if (m.start > cursor) out.push({ kind: 'text', value: input.slice(cursor, m.start) })
    out.push({ kind: m.kind, value: m.value })
    cursor = m.end
  }
  if (cursor < input.length) out.push({ kind: 'text', value: input.slice(cursor) })
  return out.length ? out : [{ kind: 'text', value: input }]
}

function Inline({ value }: { value: string }) {
  return (
    <>
      {tokenizeInline(value).map((token, index) => {
        const key = index
        switch (token.kind) {
          case 'bold': return <strong key={key} className="font-bold">{token.value}</strong>
          case 'italic': return <em key={key}>{token.value}</em>
          case 'strike': return <del key={key}>{token.value}</del>
          case 'underline': return <span key={key} className="underline underline-offset-2">{token.value}</span>
          case 'highlight': return <mark key={key} className="rounded-sm bg-yellow-200 px-0.5 text-inherit dark:bg-yellow-500/30">{token.value}</mark>
          case 'spoiler': return <details key={key} className="inline"><summary className="inline cursor-pointer list-none rounded bg-foreground px-1 text-transparent select-none hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">Spoiler</summary><span className="ms-1">{token.value}</span></details>
          case 'code': return <code key={key} dir="ltr" className="rounded border bg-muted px-1 py-0.5 font-mono text-[0.9em]">{token.value}</code>
          default: return <React.Fragment key={key}>{token.value}</React.Fragment>
        }
      })}
    </>
  )
}

/** Safe, dependency-free WhatsApp/Markdown-inspired renderer. Never interprets HTML. */
export function RichText({ text, className }: { text: string; className?: string }) {
  const lines = text.split('\n')
  const blocks: React.ReactNode[] = []
  let quote: string[] = []
  let bullets: string[] = []
  let ordered: string[] = []
  const flushQuote = () => {
    if (!quote.length) return
    blocks.push(
      <blockquote key={`q-${blocks.length}`} className="my-1 border-s-2 border-current/35 ps-3 italic opacity-90">
        {quote.map((line, i) => <React.Fragment key={i}>{i > 0 && <br />}<Inline value={line} /></React.Fragment>)}
      </blockquote>,
    )
    quote = []
  }
  const flushList = () => {
    if (bullets.length) {
      blocks.push(<ul key={`u-${blocks.length}`} className="my-1 list-disc ps-5">{bullets.map((line, i) => <li key={i}><Inline value={line} /></li>)}</ul>)
      bullets = []
    }
    if (ordered.length) {
      blocks.push(<ol key={`o-${blocks.length}`} className="my-1 list-decimal ps-5">{ordered.map((line, i) => <li key={i}><Inline value={line} /></li>)}</ol>)
      ordered = []
    }
  }
  lines.forEach((line) => {
    const q = line.match(/^\s*&gt;\s?(.*)$/) ?? line.match(/^\s*>\s?(.*)$/)
    const bullet = line.match(/^\s*[-+]\s+(.+)$/)
    const number = line.match(/^\s*\d+[.)]\s+(.+)$/)
    if (q) { flushList(); quote.push(q[1]); return }
    flushQuote()
    if (bullet) { if (ordered.length) flushList(); bullets.push(bullet[1]); return }
    if (number) { if (bullets.length) flushList(); ordered.push(number[1]); return }
    flushList()
    blocks.push(<React.Fragment key={`p-${blocks.length}`}><Inline value={line} />{blocks.length < lines.length - 1 && <br />}</React.Fragment>)
  })
  flushQuote()
  flushList()
  return <div className={className}>{blocks}</div>
}
