// "Write ordinary files": a design folder holds one subfolder per candidate (a, b, c) with an ordinary website in it:
// index.html, menu.html, visit/index.html, a style.css the pages link to, drawings as .svg files. This module only reads
// the folder into the shape the adopt step takes; adopt does the checking and reports what it could not take in.
import { readdirSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { errorWithCode } from '../core/project.mjs'
import { localDirectory, readLocalInputFile } from '../core/safe-path.mjs'
import { adoptSite } from './adopt.mjs'
import { escapeStyleText } from './css.mjs'
import { replaceStyleBlocks } from './html.mjs'
import { prerenderScripted } from './prerender.mjs'

const MAX_FILE = 300 * 1024
const MAX_PAGES = 12
const MAX_FILES = 60
const CANDIDATES = ['a', 'b', 'c']

const text = (path) => readLocalInputFile(path, { maxBytes: MAX_FILE }).toString('utf8')

function listFiles(dir, base = dir, depth = 0, found = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink() || entry.name.startsWith('.')) continue
    const path = join(dir, entry.name)
    if (entry.isDirectory()) { if (depth < 2) listFiles(path, base, depth + 1, found) } else if (found.length < MAX_FILES) found.push(relative(base, path).split(sep).join('/'))
  }
  return found
}

const routeOf = (file) => {
  const clean = file.replace(/\.html?$/i, '').replace(/(^|\/)index$/i, '')
  return '/' + clean.replace(/\/$/, '')
}

// A file the page names (a stylesheet, a drawing) must sit inside the candidate's own folder.
function localFile(folder, from, href) {
  if (!href || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#|data:)/i.test(href)) return null
  const target = resolve(folder, from.includes('/') ? from.slice(0, from.lastIndexOf('/')) : '.', href.split(/[?#]/)[0])
  const inside = relative(folder, target)
  return inside.startsWith('..') || isAbsolute(inside) ? null : target
}

// A drawing the stylesheet uses as a background (url(paper.svg)) becomes the same drawing as an inline data address, which the
// stylesheet reader accepts when the drawing is plain. A path is read from the stylesheet that names it. A large or unreadable
// drawing stays as written and is refused by the stylesheet reader as before.
const SVG_FILE_URL = /url\(\s*(["']?)([^)"'\s]+\.svg)(?:[?#][^)"'\s]*)?\1\s*\)/gi
// A drawing as it comes from a generator can carry a provenance blob, comments or unused namespaces (7 KB of metadata around a
// 300-byte drawing): those are removed, and only the characters a quoted data address cannot hold are escaped, so a plain drawing
// stays under the stylesheet reader's size limit.
function drawingForUrl(svg) {
  let out = svg.replace(/<\?xml[^>]*>|<!doctype[^>]*>/gi, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<metadata\b[\s\S]*?<\/metadata\s*>/gi, '').trim()
  for (const [, prefix] of [...out.matchAll(/\sxmlns:([\w-]+)=/g)]) {
    if (!new RegExp('[<\\s/]' + prefix + ':|\\s' + prefix + ':').test(out.replace(new RegExp('\\sxmlns:' + prefix + '="[^"]*"'), ''))) out = out.replace(new RegExp('\\sxmlns:' + prefix + '=("[^"]*"|\'[^\']*\')'), '')
  }
  return out.replace(/\s+/g, ' ').replace(/> </g, '><')
}
const escapeForUrl = (svg) => svg.replace(/%/g, '%25').replace(/#/g, '%23').replace(/</g, '%3C').replace(/>/g, '%3E').replace(/"/g, '%22').replace(/'/g, '%27')
function inlineSvgUrls(css, folder, from) {
  return css.replace(SVG_FILE_URL, (all, quote, href) => {
    const target = localFile(folder, from, href)
    if (!target) return all
    try {
      const svg = drawingForUrl(text(target))
      const payload = escapeForUrl(svg)
      return /^<svg\b/i.test(svg) && payload.length <= 4500 ? 'url("data:image/svg+xml,' + payload + '")' : all
    } catch { return all }
  })
}

const GROUP_AT_RULES = new Set(['media', 'supports', 'layer', 'container', 'scope', 'document'])

function rewriteImgSelectors(css) {
  const text = String(css ?? '')
  let out = ''
  const stack = []
  let inAtPrelude = false
  let atName = ''
  let bracketDepth = 0
  let prevNonComment = ''
  let i = 0
  while (i < text.length) {
    if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2)
      const close = end < 0 ? text.length : end + 2
      out += text.slice(i, close)
      i = close
      continue
    }
    const ch = text[i]
    if (ch === '"' || ch === "'") {
      let j = i + 1
      let broke = false
      while (j < text.length && text[j] !== ch) {
        if (text[j] === '\\') j += text.startsWith('\r\n', j + 1) ? 3 : 2
        else if (text[j] === '\n' || text[j] === '\r' || text[j] === '\f') { j++; broke = true; break }
        else j++
      }
      if (!broke && j < text.length && text[j] === ch) j++
      out += text.slice(i, j)
      prevNonComment = text[j - 1]
      i = j
      continue
    }
    if (/^url\(/i.test(text.slice(i)) && (i === 0 || !/[\w-]/.test(text[i - 1]))) {
      let pos = i + 4
      while (pos < text.length) {
        if (/\s/.test(text[pos])) pos++
        else if (text.startsWith('/*', pos)) {
          const end = text.indexOf('*/', pos + 2)
          pos = end < 0 ? text.length : end + 2
        } else break
      }
      if (pos < text.length && (text[pos] === '"' || text[pos] === "'")) {
        const q = text[pos]
        let j = pos + 1
        let broke = false
        while (j < text.length && text[j] !== q) {
          if (text[j] === '\\') j += text.startsWith('\r\n', j + 1) ? 3 : 2
          else if (text[j] === '\n' || text[j] === '\r' || text[j] === '\f') { j++; broke = true; break }
          else j++
        }
        if (!broke && j < text.length && text[j] === q) j++
        pos = j
        if (!broke) {
          while (pos < text.length && text[pos] !== ')') {
            if (text.startsWith('/*', pos)) {
              const end = text.indexOf('*/', pos + 2)
              pos = end < 0 ? text.length : end + 2
            } else pos++
          }
          if (text[pos] === ')') pos++
        }
      } else {
        while (pos < text.length && text[pos] !== ')') {
          if (text[pos] === '\\' && pos + 1 < text.length) pos += text.startsWith('\r\n', pos + 1) ? 3 : 2
          else pos++
        }
        if (text[pos] === ')') pos++
      }
      out += text.slice(i, pos)
      prevNonComment = text[pos - 1]
      i = pos
      continue
    }
    const inRuleBody = stack.length > 0 && stack[stack.length - 1] === 'rule'
    if (!inRuleBody && !inAtPrelude && ch === '@' && bracketDepth === 0) {
      const nameMatch = /^@([\w-]+)/.exec(text.slice(i))
      inAtPrelude = true
      atName = nameMatch ? nameMatch[1].toLowerCase() : ''
      out += ch
      prevNonComment = ch
      i++
      continue
    }
    if (ch === ';' && !inRuleBody) {
      inAtPrelude = false
      atName = ''
      out += ch
      prevNonComment = ch
      i++
      continue
    }
    if (ch === '[') { bracketDepth++; out += ch; prevNonComment = ch; i++; continue }
    if (ch === ']') { if (bracketDepth > 0) bracketDepth--; out += ch; prevNonComment = ch; i++; continue }
    if (ch === '{') {
      stack.push(inAtPrelude && !GROUP_AT_RULES.has(atName) ? 'rule' : inAtPrelude ? 'group' : 'rule')
      inAtPrelude = false
      atName = ''
      out += ch
      prevNonComment = ch
      i++
      continue
    }
    if (ch === '}') {
      if (stack.length > 0) stack.pop()
      inAtPrelude = false
      atName = ''
      out += ch
      prevNonComment = ch
      i++
      continue
    }
    if (!inRuleBody && !inAtPrelude && bracketDepth === 0 && /^img(?![\w-(])/i.test(text.slice(i))) {
      if (prevNonComment === '' || /[\s>+~,({};]/.test(prevNonComment)) {
        out += ':is(img,svg)'
        prevNonComment = ')'
        i += 3
        continue
      }
    }
    out += ch
    prevNonComment = ch
    i++
  }
  return out
}

function inlineLocalFiles(html, folder, file, notes) {
  let out = replaceStyleBlocks(html, (attrs, css) => '<style' + attrs + '>' + inlineSvgUrls(css, folder, file) + '</style>')
  out = out.replace(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi, (tag) => {
    const href = /href=["']([^"']+)["']/i.exec(tag)?.[1]
    const target = localFile(folder, file, href)
    if (!target) return tag
    try { return '<style>' + inlineSvgUrls(escapeStyleText(text(target)), folder, relative(folder, target).replace(/\\/g, '/')) + '</style>' } catch { notes.push({ file, item: href, why: 'the stylesheet could not be read' }); return '' }
  })
  let inlined = false
  out = out.replace(/<img\b[^>]*\bsrc=["']([^"']+\.svg)["'][^>]*>/gi, (tag, src) => {
    const target = localFile(folder, file, src)
    if (!target) return tag
    try {
      const svg = text(target).replace(/<\?xml[^>]*>|<!doctype[^>]*>/gi, '').trim()
      const label = /alt=["']([^"']*)["']/i.exec(tag)?.[1]
      if (!/<svg\b/i.test(svg)) return tag
      inlined = true
      // The drawing stays one box of the size the page asked for: the img's class, id and size go with it.
      const carried = ['class', 'id', 'width', 'height'].flatMap((name) => {
        const value = new RegExp(`\\s${name}=["']([^"']*)["']`, 'i').exec(tag)?.[1]
        const own = new RegExp(`^<svg\\b[^>]*\\s${name}=`, 'i').test(svg)
        return value !== undefined && !own && /^[\w\s.-]{0,80}$/.test(value) ? [`${name}="${value}"`] : []
      })
      const head = (label ? `<svg role="img" aria-label="${label.replace(/"/g, '&quot;')}"` : '<svg aria-hidden="true"') + (carried.length ? ' ' + carried.join(' ') : '')
      return svg.replace(/<svg\b/i, head)
    } catch { notes.push({ file, item: src, why: 'the drawing could not be read' }); return '' }
  })
  // A stylesheet written for <img> must keep working now that the drawing is an <svg>: "img" in a selector also names svg.
  if (inlined) out = replaceStyleBlocks(out, (attrs, css) => '<style' + attrs + '>' + rewriteImgSelectors(css) + '</style>')
  return out
}

// Answers { candidates: { a: { adopt: { concept, pages } } }, notes, found } for the candidate folders that exist.
export function readDesignFolder(projectRoot, name) {
  if (typeof name !== 'string' || !name || isAbsolute(name) || name.split(/[\\/]/).includes('..')) {
    throw errorWithCode('INVALID_INPUT', 'designFolder is a folder name inside the project, such as "design".')
  }
  let root
  try { root = localDirectory(join(projectRoot, name)) } catch {
    throw errorWithCode('INVALID_INPUT', `designFolder "${name}" does not exist in the project. Write the pages to ${name}/a/index.html (and b, c), then call again.`)
  }
  const candidates = {}
  const notes = []
  const found = {}
  const sources = {}
  for (const id of CANDIDATES) {
    let folder
    try { folder = localDirectory(join(root, id)) } catch { continue }
    const files = listFiles(folder)
    const htmlFiles = files.filter((file) => /\.html?$/i.test(file)).slice(0, MAX_PAGES)
    if (!htmlFiles.length) { notes.push({ candidate: id, why: 'no .html page in this folder' }); continue }
    if (!htmlFiles.some((file) => routeOf(file) === '/')) notes.push({ candidate: id, why: 'there is no index.html: the home page is missing' })
    const pages = {}
    sources[id] = {}
    for (const file of htmlFiles) {
      sources[id][routeOf(file)] = join(folder, file)
      try { pages[routeOf(file)] = inlineLocalFiles(text(join(folder, file)), folder, file, notes) } catch (error) {
        notes.push({ candidate: id, file, why: error.reason === 'tooLarge' ? `larger than ${MAX_FILE / 1024} KB` : 'could not be read' })
      }
    }
    let concept = ''
    try { concept = text(join(folder, 'concept.txt')).replace(/\s+/g, ' ').trim().slice(0, 300) } catch { /* optional */ }
    candidates[id] = { adopt: { concept, pages } }
    found[id] = { pages: Object.keys(pages), otherFiles: files.filter((file) => !/\.html?$/i.test(file) && file !== 'concept.txt') }
  }
  if (!Object.keys(candidates).length) {
    throw errorWithCode('INVALID_INPUT', `designFolder "${name}" has no candidate folder (a, b or c) with an .html page.`, { notes })
  }
  return { candidates, notes, found, sources }
}

// A revise that names the folder again: the files of every candidate that already has a design replace its pages and
// style, so editing ordinary files and asking for a revise is the whole loop. New routes become pages of the site.
// Pages with a script are run once, offline, and the markup they draw at load is kept (see prerender.mjs).
export const prerenderDesignFolder = (read, projectRoot, name, chromePath, { browserPool } = {}) =>
  prerenderScripted(read, { root: localDirectory(join(projectRoot, name)), chromePath, browserPool })

export async function designFolderPatch(ir, projectRoot, patch, { chromePath, browserPool } = {}) {
  const { designFolder, ...rest } = patch
  const folder = readDesignFolder(projectRoot, designFolder)
  await prerenderDesignFolder(folder, projectRoot, designFolder, chromePath, { browserPool })
  const design = { ...(rest.design && typeof rest.design === 'object' ? rest.design : {}) }
  const known = new Set((ir.pages ?? []).map(({ route }) => route))
  const addPages = [...(Array.isArray(rest.addPages) ? rest.addPages : [])]
  const adoptionReport = {}
  const titles = {}
  for (const [id, { adopt }] of Object.entries(folder.candidates)) {
    if (!ir.candidates?.[id]?.design) continue
    const adopted = adoptSite({ pages: adopt.pages, concept: adopt.concept, facts: ir.verifiedFacts ?? {}, brandName: ir.brand?.name ?? '' })
    design[id] = { ...design[id], ...(adopted.design.concept ? { concept: adopted.design.concept } : {}),
      css: adopted.design.css, fonts: adopted.design.fonts, pages: adopted.design.pages, ...(adopted.design.stale ? { stale: adopted.design.stale } : { stale: undefined }) }
    adoptionReport[id] = adopted.report
    for (const [route, title] of Object.entries(adopted.titles)) {
      if (title && titles[route] === undefined) titles[route] = title
      if (known.has(route)) continue
      known.add(route)
      addPages.push({ id: route === '/' ? 'home' : route.slice(1).replace(/[^\w-]+/g, '-'), route, title: title || ir.brand?.name || 'Sitebrew' })
    }
  }
  // A page title written in a page's <title> reaches the site's page list, so a revise by files updates it too.
  const pages = rest.pages ?? (ir.pages ?? []).map((page) => titles[page.route] && titles[page.route] !== page.title ? { ...page, title: titles[page.route] } : page)
  const retitled = (ir.pages ?? []).some((page, at) => pages[at] !== page)
  return { patch: { ...rest, design, ...(retitled || rest.pages ? { pages } : {}), ...(addPages.length ? { addPages } : {}) }, adoptionReport, folder }
}
