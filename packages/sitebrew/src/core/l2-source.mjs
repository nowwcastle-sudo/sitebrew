import { readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { Script } from 'node:vm'
import { errorWithCode } from './project.mjs'

const assetRoot = new URL('../../assets/', import.meta.url)
const manifest = JSON.parse(readFileSync(new URL('manifest.json', assetRoot), 'utf8'))
const unsafe = () => errorWithCode('L2_UNSAFE_CODE', 'The staged module uses unsafe or unsupported code.')
const imports = /(?:\bfrom\s*|\bimport\s*)(['"])([^'"\r\n]+)\1/g
const specifiers = (source) => [...source.matchAll(imports)].map((match) => match[2])
const withoutComments = (source) => source.replace(/("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\x60(?:\\.|[^\x60\\])*\x60)|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g,
  (text, quoted) => quoted ?? text.replace(/[^\r\n]/g, ' '))
const forbidden = /\b(?:eval|process|globalThis|document|window|localStorage|sessionStorage|dangerouslySetInnerHTML|innerHTML|outerHTML|fetch|XMLHttpRequest|WebSocket|require|constructor|__proto__|child_process)\b|<\s*script\b|\bimport\s*\(|(?:mailto|javascript)\s*:|\\u(?:[\da-f]{4}|\{)/i
const bundledImport = /^@\/(components\/ui|lib|icons)\/([\w-]+(?:\/[\w-]+)*)$/
export const isCustomComponentPath = (path) => /^components\/custom\/(?:[\w-]+\/)*[\w-]+\.(?:tsx|jsx)$/.test(path)

function assetPath(specifier) {
  const match = bundledImport.exec(specifier)
  if (!match) return undefined
  const path = match[1].replace('components/', '') + '/' + match[2]
  return ['.tsx', '.ts', '/index.tsx', '/index.ts'].map((suffix) => path + suffix)
    .find((candidate) => Object.hasOwn(manifest.localImports, candidate))
}

function lowerAndCheckJsx(code) {
  let i = 0
  const pairs = { '(': ')', '{': '}', '[': ']' }
  function readQuoted(quote, depth) {
    let out = quote
    while (i < code.length) {
      const ch = code[i++]
      out += ch
      if (ch === quote) return out
      if (ch === '\\' && i < code.length) { out += code[i++]; continue }
      if (quote === '\x60' && ch === '$' && code[i] === '{') {
        out += code[i++]
        out += readJs('}', depth + 1) + '}'
      }
    }
    throw unsafe()
  }
  function readJsx(depth) {
    const tag = /^<([A-Za-z][\w.:-]*|(?=>))/.exec(code.slice(i))
    if (!tag || depth > 80) throw unsafe()
    i += tag[0].length
    const tagName = tag[1]
    if (/^(?:iframe|object|embed|base|meta|link|style)$/i.test(tagName)) throw unsafe()
    const props = []
    const seenAttrs = new Set()
    while (i < code.length) {
      while (i < code.length && /\s/.test(code[i])) i++
      if (code.startsWith('/>', i)) { i += 2; return `__jsx(${JSON.stringify(tagName)},{${props.join(',')}})` }
      if (code[i] === '>') break
      if (code[i] === '{') {
        i++
        const expr = readJs('}', depth + 1).trim()
        if (!expr.startsWith('...') || expr.slice(3).trim() === '') throw unsafe()
        props.push(expr)
        continue
      }
      const attrMatch = /^([A-Za-z_:][\w.:-]*)/.exec(code.slice(i))
      if (!attrMatch) throw unsafe()
      const attrName = attrMatch[1]
      if (seenAttrs.has(attrName)) throw unsafe()
      seenAttrs.add(attrName)
      i += attrName.length
      while (i < code.length && /\s/.test(code[i])) i++
      if (code[i] !== '=') {
        if (i < code.length && !/[\s/>{]/.test(code[i])) throw unsafe()
        props.push(`${JSON.stringify(attrName)}:true`)
        continue
      }
      i++
      while (i < code.length && /\s/.test(code[i])) i++
      if (code[i] === '"' || code[i] === "'") {
        const quote = code[i++]
        const val = readQuoted(quote, depth)
        if (i < code.length && !/[\s/>{]/.test(code[i])) throw unsafe()
        props.push(`${JSON.stringify(attrName)}:${JSON.stringify(val.slice(1, -1))}`)
      } else if (code[i] === '{') {
        i++
        const expr = readJs('}', depth + 1).trim()
        if (!expr) throw unsafe()
        props.push(`${JSON.stringify(attrName)}:(${expr})`)
      } else {
        throw unsafe()
      }
    }
    if (code[i++] !== '>') throw unsafe()
    const children = []
    while (i < code.length) {
      if (code.startsWith('</', i)) {
        const close = /^<\/([\w.:-]*)\s*>/.exec(code.slice(i))
        if (close?.[1] !== tagName) throw unsafe()
        i += close[0].length
        return `__jsx(${JSON.stringify(tagName)},{${props.join(',')}}${children.length ? ',' + children.join(',') : ''})`
      }
      if (code[i] === '<') {
        children.push(readJsx(depth + 1))
      } else if (code[i] === '{') {
        i++
        const expr = readJs('}', depth + 1).trim()
        if (expr) children.push(`(${expr})`)
      } else {
        let start = i
        while (i < code.length && code[i] !== '<' && code[i] !== '{') {
          if (code[i] === '}') throw unsafe()
          i++
        }
        const text = code.slice(start, i)
        if (text.trim()) children.push(JSON.stringify(text))
      }
    }
    throw unsafe()
  }
  function readJs(end, depth) {
    if (depth > 80) throw unsafe()
    let out = ''
    while (i < code.length) {
      const ch = code[i++]
      if (ch === end) return out
      if (ch === '"' || ch === "'" || ch === '\x60') {
        out += readQuoted(ch, depth)
      } else if (Object.hasOwn(pairs, ch)) {
        out += ch + readJs(pairs[ch], depth + 1) + pairs[ch]
      } else if (')}]'.includes(ch)) {
        throw unsafe()
      } else if (ch === '<' && /^([A-Za-z][\w.:-]*(?:\s|\/?>)|>)/.test(code.slice(i)) &&
          !/[\w$.)\]]/.test(out.trimEnd().at(-1) ?? '') ||
          (ch === '<' && /^([A-Za-z][\w.:-]*(?:\s|\/?>)|>)/.test(code.slice(i)) && /\b(?:return|case|throw|yield)\s*$/.test(out))) {
        i--
        out += readJsx(depth + 1)
      } else if (ch === '<' && code[i] === '/') {
        throw unsafe()
      } else {
        out += ch
      }
    }
    if (end) throw unsafe()
    return out
  }
  return readJs(undefined, 0)
}

function stripTsAnnotations(ts) {
  return ts
    .replace(/^\s*import\s+type\s+[^\r\n;]+;?/gm, '')
    .replace(/^\s*(?:export\s+)?type\s+[A-Za-z_$][\w$]*(?:<[^>\r\n]+>)?\s*=[\s\S]*?(?=\n(?:export|import|const|let|var|function|class|$))/gm, '')
    .replace(/^\s*(?:export\s+)?interface\s+[A-Za-z_$][\w$]*(?:<[^>\r\n]+>)?\s*\{[\s\S]*?\n\}/gm, '')
    .replace(/(?<=\b[A-Za-z_$][\w$]*)\s*<(?:[A-Za-z_$][\w$.<>|&,\s[\]?:'"-]*)>(?=\s*\()/g, '')
    .replace(/(?<=\b(?:const|let|var)\s+[A-Za-z_$][\w$]*|\b(?:const|let|var)\s+\[[^\]]+\]|\b(?:const|let|var)\s+\{[^}]+\})\s*:\s*[^=;\r\n]+(?=\s*=)/g, '')
    .replace(/(\([\s\S]*?\))\s*:\s*[A-Za-z_$][\w$.<>|&[\]\s?]*(?=\s*(?:\{|=>))/g, '$1')
    .replace(/([,(]\s*(?:\.\.\.)?[A-Za-z_$][\w$]*\??)\s*:\s*[^,)=]+/g, (_, param) => param.replace(/\?$/, ''))
    .replace(/\s+as\s+(?:const\b|[A-Za-z_$][\w$.<>|&[\]]*)/g, '')
}

function verifyExecutableSyntax(loweredTs) {
  const js = stripTsAnnotations(loweredTs)
  const moduleFree = js
    .replace(/^\s*import\s+type\s+[^;\r\n]+;?/gm, '')
    .replace(/^\s*import\s+([\s\S]*?)\s+from\s+(['"])[^'"]+\2\s*;?/gm, (_m, clause) => {
      const cleaned = clause.replace(/\btype\s+[\w$]+(?:\s+as\s+[\w$]+)?\s*,?/g, '').trim()
      if (!cleaned) return ''
      const names = [...cleaned.matchAll(/\*\s+as\s+([\w$]+)|\b(?:[\w$]+\s+as\s+)?([\w$]+)/g)]
        .map((m) => m[1] || m[2]).filter((n) => n && n !== 'as')
      return names.length ? `var ${[...new Set(names)].join(', ')};` : ''
    })
    .replace(/^\s*import\s+(['"])[^'"]+\1\s*;?/gm, '')
    .replace(/\bexport\s+default\s+/g, 'const __default_export = ')
    .replace(/\bexport\s+\{[^}]*\}(?:\s*from\s*(['"])[^'"]+\1)?\s*;?/g, '')
    .replace(/\bexport\s+(?=(?:async\s+)?function\b|const\b|let\b|var\b|class\b)/g, '')
  try {
    new Script(moduleFree, { filename: 'l2-check.js' })
  } catch {
    throw unsafe()
  }
}

export function exportedSymbols(source) {
  const code = withoutComments(source)
  const names = new Set()
  if (/\bexport\s+default\b/.test(code)) names.add('default')
  for (const m of code.matchAll(/\bexport\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)) {
    names.add(m[1])
  }
  for (const m of code.matchAll(/\bexport\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(',')) {
      const alias = part.trim().split(/\s+as\s+/).at(-1)?.replace(/^type\s+/, '').trim()
      if (alias) names.add(alias)
    }
  }
  return names
}

export function checkL2ModuleExports(filesToWrite, entryPath) {
  const exportsByPath = new Map(Object.entries(filesToWrite).map(([p, src]) => [p, exportedSymbols(src)]))
  if (!exportsByPath.get(entryPath)?.has('default')) throw unsafe()
  const resolveLocal = (fromPath, spec) => {
    const base = posix.join(posix.dirname(fromPath), spec)
    return ['', '.tsx', '.jsx'].map((ext) => base + ext).find((candidate) => exportsByPath.has(candidate))
  }
  for (const [filePath, source] of Object.entries(filesToWrite)) {
    const code = withoutComments(source)
    for (const m of code.matchAll(/^\s*import\s+(?!type\b)([\s\S]*?)\s+from\s+(['"])(\.\/[^'"]+)\2/gm)) {
      const target = resolveLocal(filePath, m[3])
      if (!target) throw unsafe()
      const available = exportsByPath.get(target)
      const clause = m[1].trim()
      const braceStart = clause.indexOf('{')
      const defaultPart = (braceStart >= 0 ? clause.slice(0, braceStart) : clause).replace(/,\s*$/, '').trim()
      if (defaultPart && !defaultPart.startsWith('*') && !available.has('default')) throw unsafe()
      if (braceStart >= 0) {
        const inner = clause.slice(braceStart + 1, clause.lastIndexOf('}'))
        for (const item of inner.split(',')) {
          const trimmed = item.trim()
          if (!trimmed || trimmed.startsWith('type ')) continue
          const imported = trimmed.split(/\s+as\s+/)[0].trim()
          if (imported && !available.has(imported)) throw unsafe()
        }
      }
    }
  }
}

export function checkL2Source(source, path, paths, { entry = true, client = false } = {}) {
  const code = withoutComments(source)
  const dependencies = specifiers(code)
  const clientCode = client || /^\s*['"]use client['"]/.test(code) || dependencies.length > 0 || /\buse[A-Z]\w*\s*\(/.test(code)
  if (!clientCode) return 'static-jsx'
  if (forbidden.test(code) || /\bFunction\b/.test(code) || /\b(?:import|export)\b[^;\r\n]*\bfrom\s*[\x60]/.test(code) ||
      /['"]use server['"]/.test(code)) throw unsafe()
  for (const dependency of dependencies) {
    if (dependency === 'react' || dependency === 'react/jsx-runtime' || assetPath(dependency)) continue
    if (/^\.\/[\w-]+(?:\.[jt]sx)?$/.test(dependency) && ['', '.tsx', '.jsx'].some((suffix) =>
      paths.has(posix.join(posix.dirname(path), dependency + suffix)))) continue
    throw unsafe()
  }
  const defaultMatches = code.match(/\bexport\s+default\b/g) ?? []
  if (defaultMatches.length > 1) throw unsafe()
  if (entry) {
    if (defaultMatches.length !== 1 || !/\bexport\s+default\s+(?:function\b|[A-Za-z_$][\w$]*|\()/.test(code) ||
        /\bexport\s+default\s+(?:null|undefined|true|false|\d)\b/.test(code)) {
      throw unsafe()
    }
  }
  if (/\bimport\s+[\w$]+\s*=/.test(code) || !isCustomComponentPath(path)) throw unsafe()
  const lowered = lowerAndCheckJsx(code)
  verifyExecutableSyntax(lowered)
  return 'react-client'
}

const outputPath = (path) => path.startsWith('ui/') ? 'components/' + path : path
const barePackage = (specifier) => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/')

export function resolveL2Assets(sources) {
  const files = {}
  const dependencies = {}
  function add(path) {
    const target = outputPath(path)
    if (Object.hasOwn(files, target)) return
    const local = manifest.localImports[path]
    const source = readFileSync(new URL(path, assetRoot), 'utf8')
    files[target] = source.replace(imports, (original, quote, specifier) => {
      if (specifier.startsWith('.')) {
        const normalized = posix.join(posix.dirname(path), specifier)
        const dependency = local.find((child) => [child, child.replace(/\.tsx?$/, ''),
          child.replace(/\/index\.tsx?$/, '')].includes(normalized))
        if (!dependency) throw unsafe()
        return original.replace(quote + specifier + quote, quote + '@/' + outputPath(dependency).replace(/\.tsx?$/, '') + quote)
      }
      const name = barePackage(specifier)
      if (name !== 'react' && Object.hasOwn(manifest.externalVersions ?? {}, name)) dependencies[name] = manifest.externalVersions[name]
      return original
    })
    local.forEach(add)
  }
  for (const source of sources) for (const dependency of specifiers(withoutComments(source))) {
    const path = assetPath(dependency)
    if (path) add(path)
  }
  if (Object.keys(files).some((path) => path.startsWith('components/ui/'))) add('lib/utils.ts')
  return { files, dependencies }
}
