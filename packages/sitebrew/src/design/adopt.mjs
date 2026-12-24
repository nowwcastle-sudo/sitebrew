// "Design freely, then adopt": the agent writes an ordinary website (full HTML documents with <style>, inline styles,
// fonts and a little script) and Sitebrew takes it in. What it can take in becomes a checked design: styles move to the
// scoped stylesheet, owner values become bindings, forms become the built-in form, fonts map to the catalog.
// What it cannot take in is listed in the report; nothing is dropped silently.
import { catalogFamilies } from '../core/tokens.mjs'
import { scopeDesignCss } from './css.mjs'

const clip = (text, n = 90) => String(text).replace(/\s+/g, ' ').trim().slice(0, n)
const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function fontsFromLinks(html, report) {
  const known = new Map(catalogFamilies().map(({ family }) => [family.toLowerCase(), family]))
  const names = new Set()
  for (const [, href] of html.matchAll(/<link\b[^>]*href=["']([^"']*fonts\.googleapis\.com[^"']*)["'][^>]*>/gi)) {
    for (const [, raw] of href.matchAll(/family=([^&:]+)/g)) names.add(decodeURIComponent(raw.replace(/\+/g, ' ')))
  }
  // Every family of every font-family list, not only the first: a second catalog family must be listed too.
  for (const [, list] of html.matchAll(/font-family\s*:\s*([^;}]+)/gi)) {
    for (const family of list.split(',')) { const name = family.trim().replace(/^["']|["']$/g, '').replace(/\s*!important$/i, '').trim(); if (name) names.add(name) }
  }
  const fonts = []
  for (const name of names) {
    if (known.has(name.toLowerCase())) fonts.push(known.get(name.toLowerCase()))
    else if (!/^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+|inherit|initial|unset|-apple-system|blinkmacsystemfont|apple sd gothic neo|malgun gothic|segoe ui|arial|helvetica|georgia|times new roman|courier new|var\()/i.test(name)) {
      report.notTakenIn.push({ kind: 'font', item: name, why: 'not in the font catalog; the page falls back to a system font. Pick a catalog family.' })
    }
  }
  return [...new Set(fonts)]
}

function inlineStylesToClasses(html, css, counter) {
  let count = 0
  const next = html.replace(/<([a-z][\w-]*)([^<>]*?)\sstyle\s*=\s*("([^"]*)"|'([^']*)')([^<>]*)>/gi, (all, tag, before, quoted, a, b, after) => {
    count += 1
    counter.n += 1
    const name = 'sbx-' + counter.n
    css.push('.' + name + '{' + (a ?? b) + '}')
    const rest = (before + after)
    const klass = /\sclass\s*=\s*("([^"]*)"|'([^']*)')/i.exec(rest)
    return klass
      ? '<' + tag + rest.replace(klass[0], ' class="' + (klass[2] ?? klass[3]) + ' ' + name + '"') + '>'
      : '<' + tag + rest + ' class="' + name + '">'
  })
  return { html: next, moved: count }
}

function bindFacts(html, facts, brandName, report) {
  let out = html
  const bind = (value, path, label) => {
    if (typeof value !== 'string' || value.trim().length < 3) return
    const pattern = new RegExp(escapeRe(value.trim()), 'g')
    const hits = out.match(pattern)?.length ?? 0
    if (hits) { out = out.replace(pattern, '{{' + path + '}}'); report.bound.push({ fact: label, times: hits }) }
  }
  const digits = (value) => String(value ?? '').replace(/\D/g, '')
  if (digits(facts.phone).length >= 6) {
    out = out.replace(/tel:\+?[\d\s().-]{6,24}/gi, (match) => digits(match) === digits(facts.phone) ? 'tel:{{facts.phone}}' : match)
  }
  for (const key of ['hours', 'address', 'email', 'phone']) bind(facts[key], 'facts.' + key, key)
  if (facts.email) out = out.replace(new RegExp('mailto:' + escapeRe(String(facts.email)), 'gi'), 'mailto:{{facts.email}}')
  bind(brandName, 'brand.name', 'brand name')
  return out
}

// A page <title> becomes the page title in the site record, which has no bindings: fill {{brand.name}} and {{facts.x}} now
// and drop any other binding, so the saved title is plain text (a leftover {{ }} would be read as a placeholder at publish time).
function fillTitle(raw, facts, brandName) {
  return raw.replace(/\{\{\s*(brand\.name|facts\.(\w+))\s*\}\}/g, (match, whole, key) => whole === 'brand.name' ? String(brandName ?? '') : String(facts[key] ?? ''))
    .replace(/\{\{[^}]*\}\}/g, '').replace(/\s{2,}/g, ' ').replace(/^[\s·|–-]+|[\s·|–-]+$/g, '')
}

// pages: { route: full HTML document or fragment }. Returns { design, report }.
export function adoptSite({ pages, facts = {}, brandName = '', concept = '' }) {
  const report = { bound: [], swapped: [], notTakenIn: [], moved: [] }
  const css = []
  const outPages = {}
  const titles = {}
  const counter = { n: 0 }
  let fonts = []
  for (const [route, source] of Object.entries(pages ?? {})) {
    let html = String(source)
    titles[route] = clip(fillTitle(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html)?.[1] ?? '', facts, brandName), 80)
    fonts = [...new Set([...fonts, ...fontsFromLinks(html, report)])]
    for (const [, block] of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)) css.push(block.replace(/@import[^;]*;/gi, ''))
    html = html.replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, '')
    for (const [, href] of html.matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*>/gi)) {
      if (!/fonts\.googleapis\.com/.test(href)) report.notTakenIn.push({ kind: 'stylesheet', route, item: clip(href), why: 'external stylesheets are not taken in; put the rules in <style>' })
    }
    for (const [, body] of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)) {
      const script = clip(body, 120)
      if (!script) continue
      const hint = /getHours|getDay|new Date/.test(body) ? 'looks like an open/closed label: place <p data-sb-piece="open-now"></p>'
        : /submit|FormData|fetch\(/.test(body) ? 'looks like form handling: the built-in contact form does this' : 'interaction not available; use CSS (details/summary, :hover, :target) instead'
      report.notTakenIn.push({ kind: 'script', route, item: script, why: hint })
    }
    for (const [, src] of html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)) {
      report.notTakenIn.push({ kind: 'script', route, item: clip(src), why: 'script files are not taken in: use the built-in pieces (open-now, hours-week, tabs, order-total) or CSS (details/summary, :target, :has)' })
    }
    html = html.replace(/<script\b[\s\S]*?<\/script\s*>/gi, '').replace(/<title\b[\s\S]*?<\/title\s*>/gi, '')
    html = html.replace(/\s(on[a-z]+)\s*=\s*("[^"]*"|'[^']*')/gi, (all, name, value) => {
      report.notTakenIn.push({ kind: 'handler', route, item: name + '=' + clip(value, 50), why: 'event handlers are not taken in; use links, details/summary or CSS' })
      return ''
    })
    html = html.replace(/<(?:!doctype|\/?html|\/?head|\/?body|meta|title|link)\b[^>]*>/gi, '')
    const styled = inlineStylesToClasses(html, css, counter)
    html = styled.html
    if (styled.moved) report.moved.push({ route, what: 'inline style attributes', count: styled.moved, to: 'scoped classes' })
    html = bindFacts(html, facts, brandName, report)
    // A form with an email or message field becomes the built-in contact form.
    html = html.replace(/<form\b([^>]*)>([\s\S]*?)<\/form\s*>/gi, (all, attrs, inner) => {
      // Any form that collects something (a field and a button) becomes the built-in form: an order form with a name,
      // a phone and a pickup time has no email or message box, and without the swap it would do nothing when sent.
      const collects = /<(?:textarea|select)\b|<input\b(?![^>]*type=["']?(?:hidden|search)["']?)/i.test(inner) && /<button\b|type=["']?submit/i.test(inner)
      if (/data-sb-form/.test(attrs) || !collects) return all
      report.swapped.push({ route, kind: 'form', to: 'built-in contact form (opens the mail app or posts to a form service); class and id kept' })
      const keep = [/\sclass\s*=\s*("[^"]*"|'[^']*')/i.exec(attrs)?.[0], /\sid\s*=\s*("[^"]*"|'[^']*')/i.exec(attrs)?.[0]].filter(Boolean).join('')
      return '<form data-sb-form="contact"' + keep + '>' + inner + '</form>'
    })
    outPages[route] = html.trim()
  }
  const joined = css.join('\n')
  const checked = scopeDesignCss(joined, 'x')
  for (const issue of checked.issues) report.notTakenIn.push({ kind: 'css', item: issue.detail, why: issue.code })
  return { design: { concept, css: joined, fonts, pages: outPages }, titles, report }
}
