
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, extname, join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { atomicWriteFileSafe, ensureSafeDirectory, localDirectory, safeRemoveFile } from '../src/core/safe-path.mjs'
import { CC0_WEBP_PACK, readCc0PackAsset } from '../src/media/cc0-pack.mjs'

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

const excludedRecipes = [{ id: 'r11-nocturne', reason: 'excluded-by-default-until-operator-verified' }]
const recipePaths = filesUnder(join(factory, 'recipes')).filter((path) => /^[^/]+\/DESIGN\.md$/.test(path))
const recipes = []

// Read the recipe front matter's scalar and flow fields. DESIGN.md retains the full source metadata.
function readRecipeMetadata(id, design) {
  const front = /^---\n([\s\S]*?)\n---\n/.exec(design)?.[1]
  if (!front) throw new Error('Missing recipe metadata: ' + id)
  const scalar = (field, indent = '') => {
    const raw = new RegExp('^' + indent + field + ':[ \\t]+(.+)$', 'm').exec(front)?.[1].trim()
    return raw?.replace(/^(['"])(.*)\1$/, '$2')
  }
  const list = (field) => {
    const raw = scalar(field)
    return raw?.startsWith('[') && raw.endsWith(']') ? raw.slice(1, -1).split(',').map((item) => item.trim()) : []
  }
  const axes = Object.fromEntries([...scalar('axes')?.matchAll(/([a-z][a-zA-Z]*):\s*([A-Z][0-9]+)/g) ?? []]
    .map(([, axis, value]) => [axis, value]))
  if (scalar('id') !== id || !scalar('name') || !scalar('hero') || !Object.keys(axes).length) {
    throw new Error('Incomplete recipe metadata: ' + id)
  }
  const alternateHero = scalar('hero', '  ')
  return {
    id, name: scalar('name'), mood: list('mood'), axes, archetypes: list('archetypes'),
    hero: scalar('hero'), ...(alternateHero ? { alternateHero } : {}),
    motion: scalar('motion'), colorLogic: scalar('colorLogic'), dynamics: list('dynamics'), signature: list('signature'),
    fontItems: [...new Set([...front.matchAll(/\bitem:\s*(font-[a-z0-9-]+)/g)].map(([, item]) => item))].sort(),
    designPath: 'recipes/' + id + '/DESIGN.md',
  }
}

for (const path of recipePaths) {
  const id = posix.dirname(path)
  if (excludedRecipes.some((entry) => entry.id === id)) continue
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

const cc0Pack = Object.fromEntries(Object.keys(CC0_WEBP_PACK).sort().map((id) => {
  const { path, bytes, license } = readCc0PackAsset(id)
  assets.set(path, bytes)
  return [path, { sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length, license }]
}))
const fileHashes = Object.fromEntries([...assets.keys()].sort().map((path) => [
  path, cc0Pack[path]?.sha256 ?? createHash('sha256').update(assets.get(path)).digest('hex'),
]))
const locked = JSON.parse(read(join(repo, 'package-lock.json'))).packages
const externalPackages = [...new Set([...externalImports].map((specifier) =>
  specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/')))].sort()
const externalVersions = Object.fromEntries(externalPackages.map((name) => [name, locked['node_modules/' + name]?.version]))
const manifest = {
  schemaVersion: '1.0.0',
  uiComponents: ui.map((path) => 'ui/' + path), recipes, excludedRecipes, files: fileHashes,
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
    if (assets.has(path)) atomicWriteFileSafe(assetDir, path, assets.get(path), 'utf8')
    else safeRemoveFile(assetDir, path)
  }
  console.log('Synced ' + assets.size + ' asset files, ' + ui.length + ' UI components, ' + recipes.length + ' active recipes.')
}
