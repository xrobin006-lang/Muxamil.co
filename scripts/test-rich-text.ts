import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { FormattedText } from '../src/components/app/components/formatted-text'

function render(text: string, inline = false) {
  return renderToStaticMarkup(createElement(FormattedText, { text, inline }))
}

const bold = render('Meri *Baat* Suno')
assert.match(bold, /Meri[\s\S]*<strong[^>]*>[\s\S]*Baat[\s\S]*<\/strong>[\s\S]*Suno/)
assert.match(render('**bold** and __also bold__'), /<strong[^>]*>[\s\S]*bold[\s\S]*<\/strong>/)
assert.match(render('_italic_'), /<em>[\s\S]*italic[\s\S]*<\/em>/)
assert.match(render('~old~ and ~~removed~~'), /<del>[\s\S]*old[\s\S]*<\/del>/)
assert.match(render('++underlined++'), /<u>[\s\S]*underlined[\s\S]*<\/u>/)
assert.match(render('==important=='), /<mark[^>]*>[\s\S]*important[\s\S]*<\/mark>/)
assert.match(render('||spoiler||'), /<span[^>]*blur[^>]*>[\s\S]*spoiler[\s\S]*<\/span>/)
const tick = String.fromCharCode(96)
assert.match(render(tick + 'const x = 1' + tick), /<code[^>]*>const x = 1<\/code>/)
assert.match(render('> quoted text'), /<blockquote[^>]*>[\s\S]*quoted text[\s\S]*<\/blockquote>/)
assert.match(render('- first\n- second'), /<ul[^>]*>[\s\S]*<li>[\s\S]*first[\s\S]*<\/li>[\s\S]*<li>[\s\S]*second[\s\S]*<\/li>[\s\S]*<\/ul>/)
assert.match(render('1. first\n2. second'), /<ol[^>]*>[\s\S]*<li>[\s\S]*first[\s\S]*<\/li>[\s\S]*<li>[\s\S]*second[\s\S]*<\/li>[\s\S]*<\/ol>/)
assert.match(render('# Heading'), /<h1[^>]*>[\s\S]*Heading[\s\S]*<\/h1>/)
assert.match(render('## Heading two'), /<h2[^>]*>[\s\S]*Heading two[\s\S]*<\/h2>/)
assert.match(render('### Heading three'), /<h3[^>]*>[\s\S]*Heading three[\s\S]*<\/h3>/)
assert.match(render('---'), /<hr[^>]*\/>/)
const fence = tick.repeat(3)
assert.match(render(fence + '\n*literal*\n' + fence), /<pre[^>]*>[\s\S]*\*literal\*[\s\S]*<\/pre>/)

const unsafe = render('<script>alert(1)</script> *safe*')
const unsafeUppercase = render('<SCRIPT>alert(1)</SCRIPT> *safe*')
assert.match(unsafe, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
assert.match(unsafeUppercase, /&lt;SCRIPT&gt;alert\(1\)&lt;\/SCRIPT&gt;/)
assert.doesNotMatch(unsafe, /<script>/i)
assert.doesNotMatch(unsafeUppercase, /<script>/i)

// Inline title/label contexts are restricted to inline elements only.
const inline = render('# not a heading\n- not a list\n> not a quote', true)
assert.doesNotMatch(inline, /<(?:h[1-6]|ul|ol|blockquote|pre|hr)\b/)
assert.match(inline, /# not a heading/)
assert.match(inline, /- not a list/)

console.log('Rich-text formatting regression tests passed.')
