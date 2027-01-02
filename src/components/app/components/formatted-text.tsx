'use client'

import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

type InlineToken = { type: 'text' | 'bold' | 'italic' | 'strike' | 'code' | 'spoiler' | 'highlight' | 'underline'; value: string }

const INLINE_MARKERS: Array<{ marker: string; type: InlineToken['type'] }> = [
  { marker: '||', type: 'spoiler' },
  { marker: '++', type: 'underline' },
  { marker: '==', type: 'highlight' },
  { marker: '**', type: 'bold' },
  { marker: '__', type: 'bold' },
  { marker: '~~', type: 'strike' },
  { marker: '```', type: 'code' },
  { marker: '`', type: 'code' },
  { marker: '*', type: 'bold' },
  { marker: '_', type: 'italic' },
  { marker: '~', type: 'strike' },
]

function tokenizeInline(input: string): InlineToken[] {
  const result: InlineToken[] = []
  let plain = ''
  let i = 0
  const flush = () => {
    if (plain) result.push({ type: 'text', value: plain })
    plain = ''
  }
  while (i < input.length) {
    let matched = false
    for (const { marker, type } of INLINE_MARKERS) {
      if (!input.startsWith(marker, i)) continue
      const end = input.indexOf(marker, i + marker.length)
      if (end <= i + marker.length) continue
      const inner = input.slice(i + marker.length, end)
      if (!inner.trim() || (type === 'italic' && /\w/.test(input[i - 1] ?? '') && /\w/.test(input[end + marker.length] ?? ''))) continue
      if ((type === 'bold' || type === 'italic' || type === 'strike' || type === 'underline') && /^\s|\s$/.test(inner)) continue
      flush()
      result.push({ type, value: inner })
      i = end + marker.length
      matched = true
      break
    }
    if (!matched) {
      plain += input[i]
      i += 1
    }
  }
  flush()
  return result
}

function renderInline(input: string, keyPrefix: string): ReactNode[] {
  return tokenizeInline(input).map((token, index) => {
    const key = `${keyPrefix}-${index}`
    switch (token.type) {
      case 'bold': return <strong key={key} className="font-bold">{renderInline(token.value, key)}</strong>
      case 'italic': return <em key={key}>{renderInline(token.value, key)}</em>
      case 'strike': return <del key={key}>{renderInline(token.value, key)}</del>
      case 'underline': return <u key={key}>{renderInline(token.value, key)}</u>
      case 'code': return <code key={key} className="rounded bg-muted/80 px-1 py-0.5 font-mono text-[0.92em]">{token.value}</code>
      case 'spoiler': return <span key={key} className="rounded bg-current/15 px-1 blur-[3px] transition hover:blur-none focus:blur-none" tabIndex={0} title="Spoiler — hover or focus to reveal">{token.value}</span>
      case 'highlight': return <mark key={key} className="rounded bg-amber-300/70 px-1 text-inherit dark:bg-amber-400/30">{renderInline(token.value, key)}</mark>
      default: return <span key={key}>{token.value}</span>
    }
  })
}

/** Safe, lightweight Markdown-like formatting shared by user-generated text surfaces. */
export function FormattedText({ text, className, inline = false }: { text: string; className?: string; inline?: boolean }) {
  if (!text) return null
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let paragraph: string[] = []
  let list: { ordered: boolean; items: string[] } | null = null
  let code: string[] | null = null

  const flushParagraph = () => {
    if (!paragraph.length) return
    blocks.push(<span key={`p-${blocks.length}`}>{paragraph.map((line, i) => <span key={i}>{i > 0 && <br />}{renderInline(line, `p-${blocks.length}-${i}`)}</span>)}</span>)
    paragraph = []
  }
  const flushList = () => {
    if (!list) return
    const Tag = list.ordered ? 'ol' : 'ul'
    blocks.push(<Tag key={`l-${blocks.length}`} className={cn('my-1.5 space-y-0.5 pl-5', list.ordered ? 'list-decimal' : 'list-disc')}>{list.items.map((item, i) => <li key={i}>{renderInline(item, `l-${blocks.length}-${i}`)}</li>)}</Tag>)
    list = null
  }

  for (const line of lines) {
    if (code) {
      if (line.trim().startsWith('```')) {
        flushList()
        blocks.push(<pre key={`c-${blocks.length}`} className="my-1.5 overflow-x-auto rounded-lg bg-muted/80 p-2 font-mono text-[0.9em]"><code>{code.join('\n')}</code></pre>)
        code = null
      } else code.push(line)
      continue
    }
    if (line.trim().startsWith('```')) {
      flushParagraph(); flushList(); code = []
      continue
    }
    const heading = line.match(/^\s{0,3}(#{1,3})\s+(.+?)\s*#*\s*$/)
    if (heading) {
      flushParagraph()
      flushList()
      const level = heading[1].length
      const HeadingTag = level === 1 ? 'h1' : level === 2 ? 'h2' : 'h3'
      const headingClass = level === 1 ? 'my-2 text-lg font-bold' : level === 2 ? 'my-1.5 text-base font-semibold' : 'my-1 text-sm font-semibold'
      blocks.push(<HeadingTag key={`h-${blocks.length}`} className={headingClass}>{renderInline(heading[2], `h-${blocks.length}`)}</HeadingTag>)
      continue
    }
    const bullet = line.match(/^\s*[-*+]\s+(.+)$/)
    const numbered = line.match(/^\s*\d+[.)]\s+(.+)$/)
    if (bullet || numbered) {
      flushParagraph()
      const ordered = !!numbered
      if (list && list.ordered !== ordered) flushList()
      if (!list) list = { ordered, items: [] }
      list.items.push((bullet ?? numbered)![1])
      continue
    }
    flushList()
    if (/^\s*>\s?/.test(line)) {
      flushParagraph()
      blocks.push(<blockquote key={`q-${blocks.length}`} className="my-1 border-l-2 border-current/40 pl-3 opacity-90">{renderInline(line.replace(/^\s*>\s?/, ''), `q-${blocks.length}`)}</blockquote>)
      continue
    }
    if (/^\s*(---+|___+|\*\*\*+)\s*$/.test(line)) {
      flushParagraph()
      blocks.push(<hr key={`hr-${blocks.length}`} className="my-2 border-current/25" />)
      continue
    }
    if (!line.trim()) {
      flushParagraph()
      continue
    }
    paragraph.push(line)
  }
  if (code) blocks.push(<pre key={`c-${blocks.length}`} className="my-1.5 overflow-x-auto rounded-lg bg-muted/80 p-2 font-mono text-[0.9em]"><code>{code.join('\n')}</code></pre>)
  flushParagraph()
  flushList()
  if (inline) {
    // Inline contexts (e.g. post titles) must never contain block-level
    // elements. Preserve line breaks while limiting output to safe inline nodes.
    return (
      <span className={className}>
        {lines.map((line, index) => (
          <span key={index}>
            {index > 0 && <br />}
            {renderInline(line, `inline-${index}`)}
          </span>
        ))}
      </span>
    )
  }

  return (
    <div className={cn('whitespace-pre-wrap break-words', className)}>
      {blocks.map((block, i) => (
        <div key={i}>{i > 0 && <br />}{block}</div>
      ))}
    </div>
  )
}
