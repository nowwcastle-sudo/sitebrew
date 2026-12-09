
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, extname, join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { atomicWriteFileSafe, ensureSafeDirectory, localDirectory, safeRemoveFile } from '../src/core/safe-path.mjs'
import { CC0_WEBP_PACK, readCc0PackAsset } from '../src/media/cc0-pack.mjs'
import { buildDesignCatalog } from './design-catalog.mjs'

const packageDir = localDirectory(fileURLToPath(new URL('..', import.meta.url)))
const repo = join(packageDir, '..', '..')
const factory = join(repo, 'registry', 'factory')
const assetDir = join(packageDir, 'assets')
const normalize = (text) => text.replace(/\r\n?/g, '\n')
const read = (file) => normalize(readFileSync(file, 'utf8'))
const json = (value) => JSON.stringify(value, null, 2) + '\n'
const assets = new Map()
const sources = new Map()
const externalImports = new Set()
const ALIAS = '@/registry/factory/'
const IMPORT = /(\b(?:from|import)\s*(?:\(\s*)?)(['"])([^'"\r\n]+)\2/g

function filesUnder(directory) {
  if (!existsSync(directory)) return []
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return filesUnder(join(directory, entry.name)).map((path) => entry.name + '/' + path)
    if (!entry.isFile()) throw new Error('Unexpected asset file type: ' + entry.name)
    return [entry.name]
  }).sort()
}

function outputPath(source) {
  return source.replace(/^ui-src\//, 'ui/')
}

function findSource(importPath) {
  const path = importPath.replace(/^ui\//, 'ui-src/')
  for (const suffix of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) {
    const candidate = path + suffix
    if (['.ts', '.tsx'].includes(extname(candidate)) && !candidate.startsWith('../') && existsSync(join(factory, candidate))) {
      return candidate
    }
  }
  throw new Error('Missing bundled import: ' + importPath)
}

function collectSource(source) {
  if (sources.has(source)) return
  const out = outputPath(source)
  const dependencies = new Set()
  sources.set(source, dependencies)
  const file = read(join(factory, source)).replace(IMPORT, (original, prefix, quote, specifier) => {
    const internal = specifier.startsWith(ALIAS) ? specifier.slice(ALIAS.length) :
      specifier.startsWith('.') ? posix.join(posix.dirname(source), specifier) : undefined
    if (internal === undefined) {
      if (specifier.startsWith('@/')) throw new Error('Unmapped registry import: ' + specifier)
      externalImports.add(specifier)
      return original
    }
    const resolved = findSource(internal)
    const relative = posix.relative(posix.dirname(out), outputPath(resolved)).replace(/\.tsx?$/, '')
    dependencies.add(outputPath(resolved))
    collectSource(resolved)
    return prefix + quote + (relative.startsWith('.') ? relative : './' + relative) + quote
  })
  assets.set(out, file)
}

const ui = filesUnder(join(factory, 'ui-src')).filter((path) => /\.tsx?$/.test(path))
for (const path of ui) collectSource('ui-src/' + path)
for (const path of ['lib/utils.ts', 'lib/phone.ts', 'lib/retention-offer.ts', 'hooks/use-mobile.ts',
  'components/theme-provider.tsx', 'content/content-core.ts']) collectSource(path)
for (const path of filesUnder(join(factory, 'icons')).filter((path) => /\.tsx?$/.test(path))) collectSource('icons/' + path)
for (const path of filesUnder(join(factory, 'styles')).filter((path) => path.endsWith('.css') || path === 'compat.json')) {
  assets.set('styles/' + path, read(join(factory, 'styles', path)))
}
// The source compatibility table lives under styles. Also expose it beside the bundled helpers.
assets.set('lib/compat.json', assets.get('styles/compat.json'))

const excludedRecipes = []
const recipePaths = filesUnder(join(factory, 'recipes')).filter((path) => /^[^/]+\/DESIGN\.md$/.test(path))
const recipes = []

// Parse the recipe schema's YAML subset: scalars, flow collections and indented blocks.
// shortcut: anchors, tags and folded/quoted multiline scalars are outside the recipe schema.
function flowParts(value) {
  const parts = []
  let quote, depth = 0, start = 0
  for (let i = 0; i < value.length; i++) {
    const char = value[i]
    if (quote) {
      if (quote === '"' && char === '\\') i++
      else if (quote === "'" && char === "'" && value[i + 1] === "'") i++
      else if (quote === char) quote = undefined
    } else if ((char === '"' || char === "'") && (!i || /[\s:[{,]/.test(value[i - 1]))) quote = char
    else if ('[{'.includes(char)) depth++
    else if (']}'.includes(char)) depth--
    else if (char === ',' && depth === 0) {
      parts.push(value.slice(start, i).trim())
      start = i + 1
    }
    if (depth < 0) throw new Error('Unexpected flow delimiter: ' + value)
  }
  if (quote || depth) throw new Error('Unclosed flow value: ' + value)
  if (value.slice(start).trim()) parts.push(value.slice(start).trim())
  return parts
}

const mappingEntry = (line) => /^([\w-]+):(?:[ \t]+(.*)|$)/.exec(line)

function yamlValue(value) {
  if (value.startsWith('[') && value.endsWith(']')) return flowParts(value.slice(1, -1)).map(yamlValue)
  if (value.startsWith('{') && value.endsWith('}')) {
    return Object.fromEntries(flowParts(value.slice(1, -1)).map((part) => {
      const entry = mappingEntry(part)
      if (!entry) throw new Error('Invalid flow mapping: ' + part)
      return [entry[1], entry[2] === undefined ? null : yamlValue(entry[2])]
    }))
  }
  if (value.startsWith('"')) return JSON.parse(value)
  if (/^'.*'$/.test(value)) return value.slice(1, -1).replace(/''/g, "'")
  if (/^(?:null|~)$/i.test(value)) return null
  if (/^(?:true|false)$/i.test(value)) return value.toLowerCase() === 'true'
  if (/^[+-]?\d+(?:\.\d+)?$/.test(value)) return Number(value)
  return value
}

function yamlMapping(front) {
  const lines = front.split('\n').filter((line) => !/^\s*(?:#.*)?$/.test(line))
    .flatMap((line) => {
      const indent = line.length - line.trimStart().length
      const value = line.trim()
      const nested = /^-( +)(.+)$/.exec(value)
      if (!nested || !mappingEntry(nested[2])) return [{ indent, value }]
      return [{ indent, value: '-' }, { indent: indent + 1 + nested[1].length, value: nested[2] }]
    })
  let index = 0
  function block(indent) {
    const list = /^-(?: |$)/.test(lines[index].value)
    const entries = []
    while (lines[index]?.indent === indent) {
      const { value } = lines[index++]
      const entry = list ? /^-(?: (.*)|$)/.exec(value) : mappingEntry(value)
      if (!entry) throw new Error('Invalid block entry: ' + value)
      const raw = (list ? entry[1] : entry[2])?.trim()
      const parsed = raw ? yamlValue(raw) : lines[index]?.indent > indent ? block(lines[index].indent) : null
      entries.push(list ? parsed : [entry[1], parsed])
    }
    return list ? entries : Object.fromEntries(entries)
  }
  const result = block(0)
  if (index !== lines.length) throw new Error('Unexpected indentation: ' + lines[index].value)
  return result
}

function readRecipeMetadata(id, design) {
  const front = /^---\n([\s\S]*?)\n---\n/.exec(design)?.[1]
  if (!front) throw new Error('Missing recipe metadata: ' + id)
  let frontmatter
  try { frontmatter = yamlMapping(front) } catch (error) {
    throw new Error('Invalid recipe front matter: ' + id, { cause: error })
  }
  const { name, mood, axes, archetypes, hero, alternates, motion, colorLogic, dynamics, signature,
    defaultTheme = 'light', fonts, color } = frontmatter
  if (frontmatter.id !== id || !name || !hero || !motion || !colorLogic || !Object.keys(axes ?? {}).length ||
      !Array.isArray(mood) || !Array.isArray(archetypes) || !Array.isArray(dynamics) || !Array.isArray(signature) ||
      !fonts?.display?.family || !fonts?.body?.family || !color?.light || !color?.dark ||
      !['light', 'dark'].includes(defaultTheme)) {
    throw new Error('Incomplete recipe metadata: ' + id)
  }
  const fontEntries = [...Object.values(fonts), ...Object.values(alternates?.fonts ?? {})].filter(Boolean)
  return {
    id, name, mood, axes, archetypes, hero, alternateHero: alternates?.hero ?? null,
    motion, colorLogic, dynamics, signature, defaultTheme, color, dashboardOnly: id === 'r11-nocturne',
    fonts: Object.fromEntries(Object.entries(fonts).map(([role, entry]) => {
      if (entry === null) return [role, null]
      const { family, item = null, weight = null, weightKo = null } = entry
      return [role, { family, item, weight, weightKo }]
    })),
    fontItems: [...new Set(fontEntries.map(({ item }) => item).filter(Boolean))].sort(),
    designPath: 'recipes/' + id + '/DESIGN.md',
  }
}

for (const path of recipePaths) {
  const id = posix.dirname(path)
  const design = read(join(factory, 'recipes', path))
  const metadata = readRecipeMetadata(id, design)
  recipes.push(metadata)
  assets.set(metadata.designPath, design)
  assets.set('recipes/' + id + '/metadata.json', json(metadata))
}

const recipeScript = read(join(repo, 'factory', 'scripts', 'recipe.mjs'))
const catalog = /export const HEROES = \{\n([\s\S]*?)^\}/m.exec(recipeScript)?.[1]
if (!catalog) throw new Error('Hero catalog not found.')
const heroes = Object.fromEntries([...catalog.matchAll(/^\s*'([a-z0-9-]+)':\s*\{\s*label:\s*'([^']+)'\s*\},/gm)]
  .map(([, id, label]) => [id, { label }]))
for (const recipe of recipes) {
  for (const id of [recipe.hero, recipe.alternateHero].filter(Boolean)) {
    if (!Object.hasOwn(heroes, id)) throw new Error('Unknown hero in ' + recipe.id + ': ' + id)
  }
}
assets.set('recipes/heroes.json', json(heroes))
assets.set('design-catalog.json', JSON.stringify(buildDesignCatalog(join(repo, 'references'), recipes)) + '\n')
for (const mode of ['light', 'dark']) {
  const path = 'textures/glass-grain-' + mode + '.webp'
  assets.set(path, readFileSync(join(repo, 'references', path)))
}
assets.set('styles/motion.css', read(join(factory, 'motion', 'motion.css'))
  .replace(/\/\*[\s\S]*?\*\/\s*/g, '').replace(/^@theme\s*\{/m, ':root {'))

const cc0Pack = Object.fromEntries(Object.keys(CC0_WEBP_PACK).sort().map((id) => {
  const { path, bytes, license } = readCc0PackAsset(id)
  assets.set(path, bytes)
  return [path, { sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length, license }]
}))
const fileHashes = Object.fromEntries([...assets.keys()].sort().map((path) => [
  path, cc0Pack[path]?.sha256 ?? createHash('sha256').update(assets.get(path)).digest('hex'),
]))
const binaryFiles = Object.keys(fileHashes).filter((path) => Buffer.isBuffer(assets.get(path)))
const locked = JSON.parse(read(join(repo, 'package-lock.json'))).packages
const externalPackages = [...new Set([...externalImports].map((specifier) =>
  specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/')))].sort()
const externalVersions = Object.fromEntries(externalPackages.map((name) => [name, locked['node_modules/' + name]?.version]))
const manifest = {
  schemaVersion: '1.0.0',
  uiComponents: ui.map((path) => 'ui/' + path), recipes, excludedRecipes, files: fileHashes, binaryFiles,
  localImports: Object.fromEntries([...sources.keys()].sort().map((path) => [outputPath(path), [...sources.get(path)].sort()])),
  externalImports: [...externalImports].sort(), externalVersions, cc0Pack,
}
assets.set('manifest.json', json(manifest))

const current = filesUnder(assetDir)
const stale = current.filter((path) => !assets.has(path))
for (const [path, contents] of assets) {
  const target = join(assetDir, path)
  if (!existsSync(target) || (Buffer.isBuffer(contents) ? !readFileSync(target).equals(contents) : read(target) !== contents)) stale.push(path)
}
if (process.argv.includes('--check')) {
  if (stale.length) {
    console.error('Bundled assets are out of date: ' + stale.join(', '))
    process.exitCode = 1
  } else {
    console.log('Verified ' + assets.size + ' asset files, ' + ui.length + ' UI components, ' + recipes.length + ' active recipes.')
  }
} else {
  ensureSafeDirectory(packageDir, 'assets')
  for (const path of stale) {
    if (assets.has(path)) atomicWriteFileSafe(assetDir, path, assets.get(path))
    else safeRemoveFile(assetDir, path)
  }
  console.log('Synced ' + assets.size + ' asset files, ' + ui.length + ' UI components, ' + recipes.length + ' active recipes.')
}
