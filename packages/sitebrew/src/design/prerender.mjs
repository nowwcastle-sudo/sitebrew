// "Design freely, then guard": a page whose script builds part of the picture on load (a dial, a drawn arc, a list) would
// lose that part, because no design script ships to the visitor. So the page is run once, offline, in a throwaway headless
// Chrome (no network but the three font hosts a page may name, empty profile, file origin) and the markup it has after loading is kept as the page. The script
// itself is still dropped and reported; only what it drew at load survives. A page whose script reads the network
// or the cookies is not baked (the result would be stale or wrong); storage is read empty, so a script that restores saved state draws its first-visit state, and that is reported too.
import { spawn } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { stopTree } from '../qa/smoke.mjs'
import { behavioursIn } from './script-map.mjs'
import { REFUSED, judgeNetwork, networkOnly } from './prerender-network.mjs'

const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi
const SCRIPT_TAGS = /<script\b[\s\S]*?<\/script\s*>/gi
const DATA_SCRIPT = /type\s*=\s*["']?(?:application\/(?:ld\+)?json|importmap|speculationrules)/i
// What a script reads that makes a frozen result untrue later and cannot be tested by running it twice.
// Storage is not in this list: the throwaway profile is empty, so a script that reads it draws the first-visit state, which is the page a new visitor gets.
const UNSTABLE = /fetch\s*\(|XMLHttpRequest|navigator\.(?:geolocation|sendBeacon)|WebSocket|document\.cookie/
// The clock is tested another way: the page runs twice with two different fixed times, and whatever differs is time-dependent.
const FIXED_CLOCK = (ms) => `<script>(function(){var R=Date,T=${ms};function D(a,b,c,d,e,f,g){if(!(this instanceof D))return new R(T).toString();if(arguments.length===0)return new R(T);return new(Function.prototype.bind.apply(R,[null].concat([].slice.call(arguments))))}D.prototype=R.prototype;D.now=function(){return T};D.UTC=R.UTC;D.parse=R.parse;window.Date=D})()</script>`
// Times spread over the week and the day so an open/closed state changes in at least one run in most time zones.
const TIMES = [Date.UTC(2026, 2, 2, 7), Date.UTC(2026, 2, 4, 15), Date.UTC(2026, 2, 5, 22), Date.UTC(2026, 2, 8, 3)]

function scripts(html) {
  return [...html.matchAll(SCRIPT)].filter(([, attrs]) => !DATA_SCRIPT.test(attrs))
}

// Script text of a page: inline bodies and the local files named by src.
function scriptText(html, folder) {
  return scripts(html).map(([, attrs, body]) => {
    const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1]
    if (!src || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(src)) return body
    try { return readFileSync(resolve(folder, src.split(/[?#]/)[0]), 'utf8').slice(0, 300_000) } catch { return body }
  }).join('\n')
}

// Renders at different clock times: text that differs is time-dependent and is left empty; an attribute that differs is dropped
// (a class keeps only what every run has); a different tag name or number of tags means the page cannot be frozen honestly.
const attrsOf = (tag) => new Map([...tag.matchAll(/\s([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)].map(([, name, a, b, c]) => [name, a ?? b ?? c ?? '']))
const nameOf = (tag) => /^<\/?([A-Za-z][\w-]*)/.exec(tag)?.[1]?.toLowerCase()
export function mergeRuns(...runs) {
  const split = runs.map((run) => run.split(/(<[^>]*>)/))
  if (split.some((tokens) => tokens.length !== split[0].length)) return null
  const blanked = [], dropped = [], widthKept = [], emptied = new Set()
  const widthDriven = (values) => values.length >= 4 && values.length % 2 === 0 && values.every((value, at) => value === values[at % 2])
  let broken = false
  const merged = split[0].map((token, at) => {
    const column = split.map((tokens) => tokens[at])
    if (column.every((value) => value === token)) return token
    if (column.some((value) => value.startsWith('<'))) {
      if (!column.every((value) => value.startsWith('<') && nameOf(value) === nameOf(token))) { broken = true; return token }
      const maps = column.map(attrsOf)
      const kept = [...maps[0].keys()].filter((key) => maps.every((map) => map.has(key))).map((key) => {
        const values = maps.map((map) => map.get(key))
        if (values.every((value) => value === values[0])) return ` ${key}="${values[0]}"`
        // What differs only between the desktop runs and the phone runs (a viewBox a script sets for the screen it measured) is not time:
        // the desktop value stays, and the report says so. What differs between two runs of the same width depends on the time and is dropped.
        if (widthDriven(values)) { widthKept.push(key); return ` ${key}="${values[0]}"` }
        if (key === 'style') {
          const parts = values.map((value) => new Map(value.split(';').map((part) => part.trim()).filter(Boolean).map((part) => [part.split(':')[0].trim(), part])))
          const keep = (part) => { const name = part.split(':')[0].trim(); const seen = parts.map((map) => map.get(name)); return seen.every((value) => value === part) || (widthDriven(seen.map((value) => value ?? '')) && seen[0] === part) }
          const common = [...parts[0].values()].filter(keep)
          dropped.push('style')
          return common.length ? ` style="${common.join('; ')}"` : ''
        }
        if (key === 'class') {
          const has = (value, name) => value.split(/\s+/).includes(name)
          const common = values[0].split(/\s+/).filter((name) => name && (values.every((value) => has(value, name)) || widthDriven(values.map((value) => has(value, name) ? 'y' : 'n')) && has(values[0], name)))
          dropped.push('class')
          return common.length ? ` class="${common.join(' ')}"` : ''
        }
        dropped.push(key)
        return ''
      }).join('')
      for (const key of new Set(maps.flatMap((map) => [...map.keys()]))) if (!maps.every((map) => map.has(key)) && key !== 'hidden') dropped.push(key)
      // A part a script shows only on some day or hour (a "Today" tag on one row of a week) is hidden in the runs where it is not that part's
      // turn. Hidden in any run means hidden here: dropping the attribute would show the tag on every row.
      const holdHidden = maps.some((map) => map.has('hidden')) && !maps.every((map) => map.has('hidden')) ? ' hidden' : ''
      return `<${token.startsWith('</') ? '/' : ''}${nameOf(token)}${kept}${holdHidden}${/\/>$/.test(token) ? ' /' : ''}>`
    }
    blanked.push(token.trim().slice(0, 60))
    emptied.add(at)
    return ''
  })
  // An element whose only text was blanked (a status line with its dot) goes too, so no bare marker is left behind.
  const VOID_TAGS = new Set(['br', 'hr', 'img', 'input', 'wbr', 'meta', 'link'])
  const KEEPERS = /^<(?:svg|img|input|button|textarea|select|video|canvas)\b/i
  const queue = [...emptied]
  for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
    let depth = 0, open = -1
    for (let k = at - 1; k >= 0; k--) {
      const token = merged[k]
      if (typeof token !== 'string' || !token.startsWith('<')) continue
      const name = nameOf(token)
      if (VOID_TAGS.has(name) || /\/>$/.test(token)) continue
      if (token.startsWith('</')) depth++
      else if (depth === 0) { open = k; break } else depth--
    }
    if (open < 0) continue
    let close = -1
    for (let k = at + 1, level = 0; k < merged.length; k++) {
      const token = merged[k]
      if (typeof token !== 'string' || !token.startsWith('<') || VOID_TAGS.has(nameOf(token)) || /\/>$/.test(token)) continue
      if (!token.startsWith('</')) level++
      else if (level === 0) { close = k; break } else level--
    }
    if (close < 0 || nameOf(merged[close]) !== nameOf(merged[open])) continue
    const inside = merged.slice(open + 1, close)
    if (inside.some((token) => token.startsWith('<') ? KEEPERS.test(token) : token.trim())) continue
    for (let k = open; k <= close; k++) merged[k] = ''
    queue.push(open)
  }
  return broken ? null : { html: merged.join(''), blanked: blanked.filter(Boolean), dropped: [...new Set(dropped)], widthKept: [...new Set(widthKept)] }
}

function dumpDom({ chromePath, file, width = 1440, timeoutMs = 20000 }) {
  return new Promise((resolve) => {
    const profile = mkdtempSync(join(tmpdir(), 'sb-prerender-profile-'))
    const env = Object.fromEntries(['SystemRoot', 'WINDIR', 'TMP', 'TEMP', 'TMPDIR', 'HOME', 'LANG', 'PATH', 'DISPLAY']
      .filter((key) => process.env[key] !== undefined).map((key) => [key, process.env[key]]))
    const child = spawn(chromePath, ['--headless=new', '--disable-gpu', '--disable-dev-shm-usage', '--mute-audio', '--disable-extensions',
      '--disable-sync', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-breakpad',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE fonts.googleapis.com, EXCLUDE fonts.gstatic.com, EXCLUDE cdn.jsdelivr.net', '--user-data-dir=' + profile, `--window-size=${width},900`, '--virtual-time-budget=3000',
      '--dump-dom', pathToFileURL(file).href], { env, detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    let out = '', exited = false, done = false
    const finish = (value) => {
      if (done) return
      done = true
      clearTimeout(timer)
      try { stopTree(child, exited) } catch { /* already gone */ }
      try { rmSync(profile, { recursive: true, force: true }) } catch { /* temp only */ }
      resolve(value)
    }
    const timer = setTimeout(() => finish(null), timeoutMs)
    child.stdout.setEncoding('utf8').on('data', (chunk) => { if (out.length < 2_000_000) out += chunk })
    child.once('error', () => finish(null))
    child.once('exit', () => { exited = true })
    child.once('close', (code) => finish(code === 0 && /<html/i.test(out) ? out : null))
  })
}

// read: { candidates: { id: { adopt: { pages } } }, notes } from readDesignFolder. Changes the pages in place.
export async function prerenderScripted(read, { root, chromePath }) {
  const todo = Object.entries(read.candidates).flatMap(([id, { adopt }]) =>
    Object.entries(adopt.pages).filter(([, html]) => scripts(html).length).map(([route, html]) => ({ id, adopt, route, html })))
  if (!todo.length) return read
  for (const { id, adopt, route, html } of todo) {
    const note = (why) => read.notes.push({ candidate: id, file: route, why })
    if (!chromePath) { note('this page has a script and no browser was found to run it once: what the script draws is missing'); continue }
    const text = scriptText(html, join(root, id))
    const askedNetwork = UNSTABLE.test(text)
    if (askedNetwork && !networkOnly(text)) {
      note('this page\'s script reads the network, so its result is not frozen into the page; what it draws is missing')
      continue
    }
    const temp = mkdtempSync(join(tmpdir(), 'sb-prerender-'))
    try {
      cpSync(join(root, id), temp, { recursive: true, filter: (source) => !/(^|[\\/])\./.test(source.slice(join(root, id).length)) })
      const file = join(temp, '__page.html')
      const runs = []
      // A script that only asks the network is frozen when what it draws is the same whether it is refused or answered with nothing.
      if (askedNetwork) {
        const verdict = await judgeNetwork(async (prelude) => {
          writeFileSync(file, /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (tag) => tag + FIXED_CLOCK(TIMES[0]) + prelude) : FIXED_CLOCK(TIMES[0]) + prelude + html)
          return dumpDom({ chromePath, file })
        })
        if (!verdict.frozen) {
          note('this page\'s script asks the network and what it draws depends on the answer, so it is not frozen into the page; what it draws is missing' +
            (verdict.spots?.length ? ' (' + verdict.spots.join(', ') + ' stays empty: write that content into the page as text)' : '') + (verdict.why ? '. ' + verdict.why : ''))
          continue
        }
      }
      const prelude = askedNetwork ? REFUSED : ''
      // Alternate desktop and phone width: what a script measured for one width and baked into a style would be wrong for the other.
      for (const [at, ms] of TIMES.entries()) {
        writeFileSync(file, /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (tag) => tag + FIXED_CLOCK(ms) + prelude) : FIXED_CLOCK(ms) + prelude + html)
        runs.push(await dumpDom({ chromePath, file, width: at % 2 ? 390 : 1440 }))
      }
      if (runs.some((dom) => !dom || dom.length < html.length / 4)) { note('the page\'s script could not be run once; what it draws is missing'); continue }
      const merged = mergeRuns(...runs.map((dom) => dom.replace(SCRIPT_TAGS, '')))
      if (!merged) { note('what this page\'s script draws depends on the time of day in its structure, so it is not frozen into the page; what it draws is missing'); continue }
      adopt.pages[route] = merged.html.replace(/^<!doctype[^>]*>/i, '').replace(SCRIPT_TAGS, '').replace(/<noscript\b[\s\S]*?<\/noscript\s*>/gi, '')
      const lost = behavioursIn(scriptText(html, join(root, id)))
      note('the page\'s script was run offline and what it had drawn at load was kept; the script itself is not part of the site (no interaction)' +
        (lost.length ? '. Not carried over: ' + lost.join('; ') : '') +
        (merged.blanked.length ? '. Time-dependent text was left empty (' + merged.blanked.slice(0, 3).map((text) => '"' + text + '"').join(', ') + '): use the built-in open-now piece for an open/closed label' : '') +
        (merged.dropped.length ? '. Attributes that differ by time of day were removed (' + merged.dropped.join(', ') + ')' : '') +
        (merged.widthKept.length ? '. Attributes the script set for the screen it measured keep their desktop value (' + merged.widthKept.join(', ') + ')' : ''))
    } catch { note('the page\'s script could not be run once; what it draws is missing') } finally {
      try { rmSync(temp, { recursive: true, force: true }) } catch { /* temp only */ }
    }
  }
  return read
}
