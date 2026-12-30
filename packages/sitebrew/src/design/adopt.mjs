// "Design freely, then adopt": the agent writes an ordinary website (full HTML documents with <style>, inline styles,
// fonts and a little script) and Sitebrew takes it in. What it can take in becomes a checked design: styles move to the
// scoped stylesheet, owner values become bindings, forms become the built-in form, fonts map to the catalog.
// What it cannot take in is listed in the report; nothing is dropped silently.
import { mapInteractions, sentencesAroundDeadControls } from './script-map.mjs'
import { shorthandFamilies } from './font-shorthand.mjs'
import { catalogFamilies } from '../core/tokens.mjs'
import { scopeDesignCss, splitTop } from './css.mjs'
import { fillBindings } from './html.mjs'

// A page <title> written with bindings ("오시는 길 · {{brand.name}}") must not reach the page title as braces:
// bindings are filled from the same record the page gets, unknown ones are dropped with the separator they leave behind.
const fillTitle = (text, facts, brandName) => fillBindings(text, { facts, brand: { name: brandName } })
  .replace(/\s+/g, ' ').replace(/^[\s·|–—-]+|[\s·|–—-]+$/g, '')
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
  // The `font:` shorthand names a family after the size ("700 2rem/1.1 Fraunces, serif"), and a custom property may hold the stack
  // (`--display: "Fraunces", serif`). A catalog family named there is loaded too; an unknown one inside a custom property is left alone.
  for (const [, value] of html.matchAll(/(?<![-\w])font\s*:\s*([^;}]+)/gi)) {
    for (const name of shorthandFamilies(value)) names.add(name)
  }
  for (const [, value] of html.matchAll(/--[\w-]+\s*:\s*([^;}]+)/g)) {
    for (const family of value.split(',')) { const name = family.trim().replace(/^["']|["']$/g, '').trim(); if (known.has(name.toLowerCase())) names.add(name) }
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

// A design that ships its own font file names it with its own @font-face ("Hanken", "Atkinson Next"). When the name is, or
// is part of, a family Sitebrew loads ("Hanken Grotesk", "Atkinson Hyperlegible Next"), the page uses that family instead.
const words = (text) => String(text).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean)
function catalogMatch(name, known) {
  const mine = words(name)
  if (!mine.length) return null
  const exact = known.get(mine.join(' '))
  if (exact) return exact
  const hits = [...known.entries()].filter(([key]) => { const theirs = key.split(' '); return mine.length >= 1 && mine.join('').length >= 4 && mine.every((word) => theirs.includes(word)) })
  return hits.length === 1 ? hits[0][1] : null
}
function applyFontAliases(html, report) {
  const known = new Map(catalogFamilies().map(({ family }) => [words(family).join(' '), family]))
  const aliases = new Map()
  for (const [, body] of html.matchAll(/@font-face\s*\{([^}]*)\}/gi)) {
    const family = /font-family\s*:\s*([^;]+)/i.exec(body)?.[1]?.trim().replace(/^["']|["']$/g, '')
    if (!family || known.has(words(family).join(' '))) continue
    const file = /url\(\s*["']?([^"')]+)/i.exec(body)?.[1]?.split(/[?#]/)[0].split('/').pop() ?? ''
    const target = catalogMatch(family, known) ?? catalogMatch(file.replace(/\.[a-z0-9]+$/i, '').replace(/-(?:latin|normal|italic|wght|variable|regular|\d+).*$/i, ''), known)
    if (target) aliases.set(family, target)
  }
  let out = html
  for (const [family, target] of aliases) {
    const escaped = family.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    out = out.replace(/(font(?:-family)?\s*:[^;}]*)/gi, (declaration) => declaration.replace(new RegExp('(["\']?)' + escaped + '\\1(?=\\s*[,;}!]|\\s*$)', 'gi'), '"' + target + '"'))
    report.swapped.push({ kind: 'font', from: family, to: target, why: 'the design\'s own font file is the same family as one Sitebrew loads' })
  }
  return out
}

// Links between the pages of an ordinary website are relative files ("visit.html", "../index.html", "menu/"). Here every page is a route.
// The part of a page before its body (or, with no body tag, before its first drawing): where the page's own <title> lives.
function beforeBody(html) {
  const body = /<body\b/i.exec(html)?.index ?? -1
  const drawing = /<svg\b/i.exec(html)?.index ?? -1
  const cuts = [body, drawing].filter((at) => at >= 0)
  return cuts.length ? html.slice(0, Math.min(...cuts)) : html
}

const routeOfHref = (href, route, known) => {
  if (!href || /^(?:[a-z][a-z0-9+.-]*:|\/|#|\?)/i.test(href)) return null
  const [path, hash = ''] = href.split('#')
  const parent = route === '/' ? '/' : route.slice(0, route.lastIndexOf('/') + 1)
  for (const base of [parent, route === '/' ? '/' : route + '/']) {
    let target
    try { target = new URL(path, 'http://x' + base).pathname } catch { return null }
    const clean = '/' + target.replace(/^\//, '').replace(/\.html?$/i, '').replace(/(^|\/)index$/i, '').replace(/\/$/, '')
    const candidate = clean === '/' ? '/' : clean
    if (known.has(candidate)) return candidate + (hash ? '#' + hash : '')
  }
  return null
}

// An inline style beats every ordinary rule of the page, whatever its selector. As a class it would lose to ".info .v" and
// the like, so the moved declarations are marked important, which keeps that order. Motion, minimum sizes and generated
// content stay as they are: Sitebrew's own floors for those are important too, and an inline value must not win over them.
const FLOORED = /^(?:animation|transition|scroll-behavior|min-width|min-height|outline|content$)/
const asInlinePriority = (text) => splitTop(text, ';').map((declaration) => {
  const at = declaration.indexOf(':')
  const property = declaration.slice(0, at).trim().toLowerCase()
  return at < 1 || /!\s*important\s*$/i.test(declaration) || FLOORED.test(property) ? declaration.trim() : declaration.trim() + ' !important'
}).filter(Boolean).join(';')

function inlineStylesToClasses(html, css, counter) {
  let count = 0
  const next = html.replace(/<([a-z][\w-]*)([^<>]*?)\sstyle\s*=\s*("([^"]*)"|'([^']*)')([^<>]*)>/gi, (all, tag, before, quoted, a, b, after) => {
    count += 1
    counter.n += 1
    const name = 'sbx-' + counter.n
    css.push('.' + name + '{' + asInlinePriority(a ?? b) + '}')
    const rest = (before + after)
    const klass = /\sclass\s*=\s*("([^"]*)"|'([^']*)')/i.exec(rest)
    return klass
      ? '<' + tag + rest.replace(klass[0], ' class="' + (klass[2] ?? klass[3]) + ' ' + name + '"') + '>'
      : '<' + tag + rest + ' class="' + name + '">'
  })
  return { html: next, moved: count }
}

const digits = (value) => String(value ?? '').replace(/\D/g, '')
// The same telephone number written two ways: equal digits, or one with a country code in front (the national zero left out).
const sameNumber = (a, b) => {
  const x = digits(a).replace(/^0+/, ''), y = digits(b).replace(/^0+/, '')
  if (x.length < 7 || y.length < 7) return false
  const [long, short] = x.length >= y.length ? [x, y] : [y, x]
  return long === short || (long.endsWith(short) && long.length - short.length <= 3)
}
function bindFacts(html, facts, brandName, report) {
  let out = html
  const bind = (value, path, label) => {
    if (typeof value !== 'string' || value.trim().length < 3) return
    const pattern = new RegExp(escapeRe(value.trim()), 'g')
    const hits = out.match(pattern)?.length ?? 0
    if (hits) { out = out.replace(pattern, '{{' + path + '}}'); report.bound.push({ fact: label, times: hits }) }
  }
  // The owner's number, however the designer wrote it: "(512) 555-0124", "512.555.0124", "+1 512 555 0124" and tel:+15125550124 are one
  // number. Every spelling becomes the binding, so one edit of the fact reaches the visible text, the link and the aria-labels.
  if (digits(facts.phone).length >= 6) {
    out = out.replace(/tel:\+?[\d\s().-]{6,24}/gi, (match) => sameNumber(match, facts.phone) ? 'tel:{{facts.phone}}' : match)
    const spelled = /(?<![\w.{}-])\+?\(?\d[\d\s().-]{5,17}\d(?![\w}])/g
    let spellings = 0
    // A number inside some other web address (wa.me/15125550124) stays: a filled-in "(512) 555-0124" would break that link.
    out = out.replace(spelled, (match, at, whole) => match.includes('{{') || !sameNumber(match, facts.phone) || /\shref\s*=\s*["'][^"']*$/i.test(whole.slice(Math.max(0, at - 160), at)) ? match : (spellings += 1, '{{facts.phone}}'))
    if (spellings) report.bound.push({ fact: 'phone', times: spellings })
  }
  if (facts.email) {
    // "@" written as an entity or %40, and an address broken up with soft hyphens or <wbr>, are still the same address.
    out = out.replace(/&#(?:x40|64);|&commat;/gi, '@').replace(/(mailto:[^"'\s>]*?)%40/gi, '$1@')
    const soft = '(?:<wbr\\s*\\/?>|&shy;|&#173;|\\u00ad|\\u200b)*'
    const mail = new RegExp([...String(facts.email).trim()].map(escapeRe).join(soft), 'gi')
    let mails = 0
    out = out.replace(mail, () => (mails += 1, '{{facts.email}}'))
    if (mails) report.bound.push({ fact: 'email', times: mails })
  }
  for (const key of ['hours', 'address']) bind(facts[key], 'facts.' + key, key)
  bind(brandName, 'brand.name', 'brand name')
  return out
}

function stripEventHandlers(html, onHandler) {
  let out = ''
  let i = 0
  while (i < html.length) {
    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4)
      const close = end < 0 ? html.length : end + 3
      out += html.slice(i, close)
      i = close
      continue
    }
    const lt = html.indexOf('<', i)
    if (lt < 0) { out += html.slice(i); break }
    out += html.slice(i, lt)
    if (lt + 1 >= html.length || !/[A-Za-z]/.test(html[lt + 1])) {
      out += '<'
      i = lt + 1
      continue
    }
    let pos = lt + 1
    while (pos < html.length && /[\w-]/.test(html[pos])) pos++
    const tagName = html.slice(lt + 1, pos)
    const attrs = []
    let selfClose = false
    while (pos < html.length) {
      while (pos < html.length && (html[pos] === '/' || /\s/.test(html[pos]))) {
        if (html[pos] === '/' && html[pos + 1] === '>') { selfClose = true; pos++; break }
        pos++
      }
      if (pos >= html.length || html[pos] === '>') break
      const nameStart = pos
      while (pos < html.length && !/[\s=/>"']/.test(html[pos])) pos++
      const attrName = html.slice(nameStart, pos)
      if (!attrName) { pos++; continue }
      while (pos < html.length && /\s/.test(html[pos])) pos++
      let rawValue = null
      let quote = ''
      if (html[pos] === '=') {
        pos++
        while (pos < html.length && /\s/.test(html[pos])) pos++
        if (html[pos] === '"' || html[pos] === "'") {
          quote = html[pos]
          pos++
          const valStart = pos
          while (pos < html.length && html[pos] !== quote) pos++
          rawValue = html.slice(valStart, pos)
          if (html[pos] === quote) pos++
        } else {
          const valStart = pos
          while (pos < html.length && !/[\s>]/.test(html[pos])) {
            if (html[pos] === '/' && html[pos + 1] === '>') break
            pos++
          }
          rawValue = html.slice(valStart, pos)
        }
      }
      attrs.push({ name: attrName, rawValue, quote })
    }
    if (html[pos] === '>') pos++
    i = pos

    const kept = []
    for (const attr of attrs) {
      if (attr.name.toLowerCase().startsWith('on')) {
        const value = attr.rawValue === null ? '' : `${attr.quote}${attr.rawValue}${attr.quote}`
        onHandler(attr.name, value)
        continue
      }
      if (attr.rawValue === null) kept.push(attr.name)
      else if (attr.quote) kept.push(`${attr.name}=${attr.quote}${attr.rawValue}${attr.quote}`)
      else kept.push(`${attr.name}=${attr.rawValue}`)
    }
    out += `<${tagName}${kept.length ? ' ' + kept.join(' ') : ''}${selfClose ? ' /' : ''}>`
  }
  return out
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
    let html = applyFontAliases(String(source), report)
    titles[route] = clip(fillTitle(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(beforeBody(html))?.[1] ?? '', facts, brandName), 80)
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
    // A script that is not carried leaves sentences behind that describe what it did; they are named so they are removed or rewritten with it.
    const hadScript = /<script\b/i.test(html)
    html = html.replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    // Only the page's own <title> goes: a <title> inside a drawing is the drawing's accessible name and stays.
    html = (() => { const cut = beforeBody(html).length; return html.slice(0, cut).replace(/<title\b[\s\S]*?<\/title\s*>/gi, '') + html.slice(cut) })()
    html = stripEventHandlers(html, (name, value) => {
      report.notTakenIn.push({ kind: 'handler', route, item: value ? name + '=' + clip(value, 50) : name, why: 'event handlers are not taken in; use links, details/summary or CSS' })
    })
    html = html.replace(/<(?:!doctype|\/?html|\/?head|\/?body|meta|link)\b[^>]*>/gi, '')
    const mapped = mapInteractions(html)
    html = mapped.html
    for (const item of mapped.carried) report.swapped.push({ route, kind: item.kind, count: item.count, to: item.as })
    for (const note of mapped.notes) report.notTakenIn.push({ kind: 'button', route, item: note.item, why: note.why })
    const styled = inlineStylesToClasses(html, css, counter)
    html = styled.html
    if (styled.moved) report.moved.push({ route, what: 'inline style attributes', count: styled.moved, to: 'scoped classes' })
    let relinked = 0
    html = html.replace(/(<a\b[^>]*?\shref\s*=\s*)("([^"]*)"|'([^']*)')/gi, (all, before, quoted, a, b) => {
      const next = routeOfHref(a ?? b, route, new Set(Object.keys(pages)))
      if (next === null) return all
      relinked += 1
      return before + '"' + next + '"'
    })
    if (relinked) report.moved.push({ route, what: 'links to other pages of the site', count: relinked, to: 'routes' })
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
    if (hadScript) {
      const formReplaced = report.swapped.some((item) => item.route === route && item.kind === 'form')
      for (const sentence of sentencesAroundDeadControls(html, { formReplaced })) if (!report.notTakenIn.some((entry) => entry.item === sentence)) report.notTakenIn.push({ kind: 'sentence', route, item: sentence, why: 'this sentence describes something the designer\'s script did; the script is not carried, so remove or rewrite it' })
    }
    outPages[route] = html.trim()
  }
  const joined = css.join('\n')
  const checked = scopeDesignCss(joined, 'x')
  for (const issue of checked.issues) report.notTakenIn.push({ kind: 'css', item: issue.detail, why: issue.code })
  // Sentences that describe what a script not carried used to do: kept with the design so they block until they are removed or rewritten.
  const stale = [...new Set(report.notTakenIn.filter(({ why }) => /^this sentence /.test(why ?? '')).map(({ item }) => item))].slice(0, 12)
  return { design: { concept, css: joined, fonts, pages: outPages, ...(stale.length ? { stale } : {}) }, titles, report }
}
