import { readFileSync } from 'node:fs'
import { posix } from 'node:path'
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

// Balance JSX tags separately from JavaScript expressions and TypeScript type arguments.
function checkStructure(code) {
  let i = 0
  const pairs = { '(': ')', '{': '}', '[': ']' }
  function quoted(quote, depth) {
    while (i < code.length) {
      const ch = code[i++]
      if (ch === quote) return
      if (ch === '\\') i++
      if (quote === '\x60' && ch === '$' && code[i] === '{') {
        i++
        js('}', depth + 1)
      }
    }
    throw unsafe()
  }
  function jsx(depth) {
    const tag = /^<([A-Za-z][\w.:-]*|(?=>))/.exec(code.slice(i))
    if (!tag || depth > 80) throw unsafe()
    i += tag[0].length
    if (/^(?:iframe|object|embed|base|meta|link|style)$/i.test(tag[1])) throw unsafe()
    while (i < code.length && code[i] !== '>') {
      if (code.startsWith('/>', i)) { i += 2; return }
      const ch = code[i++]
      if (ch === '"' || ch === "'") quoted(ch, depth)
      else if (ch === '{') js('}', depth + 1)
      else if (ch === '<' || ch === '}') throw unsafe()
    }
    if (code[i++] !== '>') throw unsafe()
    while (i < code.length) {
      if (code.startsWith('</', i)) {
        const close = /^<\/([\w.:-]*)\s*>/.exec(code.slice(i))
        if (close?.[1] !== tag[1]) throw unsafe()
        i += close[0].length
        return
      }
      if (code[i] === '<') jsx(depth + 1)
      else if (code[i++] === '{') js('}', depth + 1)
    }
    throw unsafe()
  }
  function js(end, depth) {
    if (depth > 80) throw unsafe()
    while (i < code.length) {
      const ch = code[i++]
      if (ch === end) return
      if (ch === '"' || ch === "'" || ch === '\x60') quoted(ch, depth)
      else if (Object.hasOwn(pairs, ch)) js(pairs[ch], depth + 1)
      else if (')}]'.includes(ch)) throw unsafe()
      else if (ch === '<' && /^([\w.:-]+(?:\s|\/?>)|>)/.test(code.slice(i)) &&
          !/[\w.)\]]/.test(code[i - 2] ?? '')) {
        i--
        jsx(depth + 1)
      } else if (ch === '<' && code[i] === '/') throw unsafe()
    }
    if (end) throw unsafe()
  }
  js(undefined, 0)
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
  if (entry && !/\bexport\s+default\s+(?:function\b|[\w$]+|\()/.test(code)) throw unsafe()
  if (/\bimport\s+[\w$]+\s*=/.test(code) || !isCustomComponentPath(path)) throw unsafe()
  checkStructure(code)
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
