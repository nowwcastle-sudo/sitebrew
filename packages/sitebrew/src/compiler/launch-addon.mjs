import { createHash, randomUUID } from 'node:crypto'
import { readdirSync, renameSync, rmSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { COMPILER_VERSION, errorWithCode, projectRegistry } from '../core/project.mjs'
import { atLeast } from '../core/preflight.mjs'
import { atomicWriteFileSafe, ensureSafeDirectory, isSafeRelativePath, localDirectory, lstatIfPresent,
  readLocalInputFile, resolveSafeWritePath } from '../core/safe-path.mjs'
import { fetchPinnedBytes } from '../core/reference.mjs'
import { isRecord, isRevision } from '../core/ir.mjs'
import { runTruthGate } from '../core/truth.mjs'
import { buildNextjsOutput } from './nextjs.mjs'
import { analyzeOwnershipConflicts } from './ownership.mjs'

const staticTargets = ['cloudflare-pages', 'github-pages', 'netlify']
const databaseAddon = /(?:^|[./_-])(?:db|database|postgres|auth|billing)(?:$|[./_-])/i
const isPage = (path) => /^app\/(?:.*\/)?page\.[jt]sx?$/.test(path)
const isCustom = (path) => path.startsWith('components/custom/')
const catalogPath = 'features/outcomes.generated.json'
const composePath = 'scripts/compose/compose-product.mjs'
const loopPath = 'template/e2e/loop-steps.json'
const bundleLimit = 32 * 1024 * 1024
const removeStage = (root, path) =>
  rmSync(resolveSafeWritePath(root, path), { recursive: true, force: true, maxRetries: 3 })
const read = (root, path) => readLocalInputFile(path, { root })
const readJson = (root, path) => JSON.parse(read(root, path).toString('utf8'))
const unsafePath = () => errorWithCode('UNSAFE_PATH', 'The Launch Add-on contains an unsafe path.')
const invalidBundle = () => errorWithCode('LAUNCH_ADDON_INVALID_BUNDLE', 'The Launch Add-on bundle is invalid.')

export function validateLaunchAddonPreflight({
  outputMode, target, launchAddons = [], nodeVersion = process.versions.node, env = process.env, allowMissingDbPlan = false,
}) {
  const blockers = []
  if (!Array.isArray(launchAddons) || launchAddons.some((addon) => typeof addon !== 'string' ||
      !/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(addon))) {
    return { ok: false, blockers: [{ code: 'INVALID_LAUNCH_ADDONS' }] }
  }
  if (outputMode === 'server' || launchAddons.length) {
    if (!atLeast(nodeVersion, [24, 13, 0])) blockers.push({ code: 'SERVER_REQUIRES_NODE_24_13', minimum: '24.13.0' })
    if (staticTargets.includes(target)) blockers.push({ code: 'TARGET_UNSUPPORTED_FOR_SERVER', recommendedTargets: ['vercel', 'aws', 'docker'] })
    if (launchAddons.some((addon) => databaseAddon.test(addon)) && !env.DATABASE_URL?.trim() &&
        !(allowMissingDbPlan === true && target === undefined)) blockers.push({ code: 'DATABASE_URL_MISSING' })
  }
  return { ok: blockers.length === 0, blockers }
}

export function launchAddonManifest({ projectRoot, launchAddons, manifest, files, launchFactoryDir = null }) {
  const existing = []
  function findPages(relative) {
    const dir = resolveSafeWritePath(projectRoot, relative)
    if (!lstatIfPresent(dir)?.isDirectory()) return
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      const path = relative + '/' + item.name
      if (item.isDirectory()) findPages(path)
      else if (item.isFile() && isPage(path)) existing.push(path)
    }
  }
  findPages('app')
  const preservePaths = [...new Set([...Object.entries(manifest.fileOwnership)
    .filter(([path, entry]) => entry.owner === 'custom' || isPage(path)).map(([path]) => path),
    ...existing, ...Object.keys(files).filter(isPage)])].sort()
  return {
    version: COMPILER_VERSION,
    bundle: { path: launchFactoryDir ?? null, ref: 'v' + COMPILER_VERSION },
    launchAddons: [...new Set(launchAddons)],
    composeProduct: { entry: composePath, export: 'composeProduct',
      merge: 'staged', requiresMigrationPlan: launchAddons.some((addon) => databaseAddon.test(addon)) },
    preservePaths,
  }
}

function launcherDirectory(dir) {
  let root
  try { root = localDirectory(dir) } catch (error) {
    if (error.code !== 'ENOENT') throw error
    throw errorWithCode('LAUNCH_ADDON_SOURCE_INVALID', 'The Launch Factory directory does not exist.')
  }
  if (![catalogPath, composePath].every((path) => lstatIfPresent(resolveSafeWritePath(root, path))?.isFile())) {
    throw errorWithCode('LAUNCH_ADDON_SOURCE_INVALID', 'The Launch Factory source is incomplete.')
  }
  return root
}

function checkedRelative(path) {
  if (!isSafeRelativePath(path) || path.includes('\\')) throw unsafePath()
  return path
}

function tarEntries(bytes) {
  const entries = []
  const text = (field) => {
    const end = field.indexOf(0)
    if (end >= 0 && field.subarray(end).some(Boolean)) throw unsafePath()
    return new TextDecoder('utf-8', { fatal: true }).decode(end < 0 ? field : field.subarray(0, end))
  }
  for (let offset = 0; offset + 512 <= bytes.length;) {
    const header = bytes.subarray(offset, offset + 512)
    if (!header.some(Boolean)) {
      if (bytes.subarray(offset).some(Boolean)) throw invalidBundle()
      return entries
    }
    if (header.toString('ascii', 257, 262) !== 'ustar') throw invalidBundle()
    const sizeField = header.toString('ascii', 124, 136).replace(/\0.*$/, '').trim()
    const size = /^[0-7]+$/.test(sizeField) ? parseInt(sizeField, 8) : NaN
    const checksum = header.toString('ascii', 148, 156).replace(/\0.*$/, '').trim()
    const sum = header.reduce((total, byte, i) => total + (i >= 148 && i < 156 ? 32 : byte), 0)
    if (!/^[0-7]+$/.test(checksum) || parseInt(checksum, 8) !== sum) throw invalidBundle()
    const type = header[156]
    if (![0, 48, 53].includes(type)) throw unsafePath()
    const name = [text(header.subarray(345, 500)), text(header.subarray(0, 100))].filter(Boolean).join('/')
    const path = checkedRelative(type === 53 ? name.replace(/\/$/, '') : name)
    const start = offset + 512
    offset = start + Math.ceil(size / 512) * 512
    if (!Number.isSafeInteger(size) || offset > bytes.length || (type === 53 && size !== 0)) throw invalidBundle()
    entries.push([path, type === 53 ? null : bytes.subarray(start, start + size)])
  }
  throw invalidBundle()
}

function jsonEntries(bytes) {
  const bundle = JSON.parse(bytes.toString('utf8'))
  if (!isRecord(bundle?.files)) throw invalidBundle()
  return Object.entries(bundle.files).map(([path, content]) => {
    checkedRelative(path)
    if (typeof content !== 'string') throw invalidBundle()
    const encoded = content.replace(/^base64:/, '')
    const binary = Buffer.from(encoded, 'base64')
    const canonical = binary.toString('base64') === encoded
    if (content.startsWith('base64:') && !canonical) throw invalidBundle()
    // Use utf8: for plain text that also happens to be canonical base64.
    return [path, canonical ? binary : Buffer.from(content.replace(/^utf8:/, ''))]
  })
}

function bundleEntries(bytes) {
  try {
    const entries = bytes[0] === 0x1f && bytes[1] === 0x8b
      ? tarEntries(gunzipSync(bytes, { maxOutputLength: bundleLimit })) : jsonEntries(bytes)
    const paths = new Set()
    for (const [path] of entries) {
      const key = path.normalize('NFC').toLowerCase()
      if (paths.has(key)) throw unsafePath()
      paths.add(key)
    }
    return entries
  } catch (error) {
    if (error.code === 'UNSAFE_PATH') throw error
    throw invalidBundle()
  }
}

export async function resolveLaunchFactorySource({ projectRoot, launchFactoryDir, launchBundle, env = process.env,
  requestImpl, lookupImpl }) {
  const explicit = launchFactoryDir ?? env.SITEBREW_LAUNCH_FACTORY_DIR ?? env.LF_DIR
  if (explicit !== undefined) return { kind: 'local', lfDir: launcherDirectory(explicit), sha256: null, cached: false }
  const bundle = launchBundle ?? { url: env.SITEBREW_LAUNCH_ADDON_URL, sha256: env.SITEBREW_LAUNCH_ADDON_SHA256 }
  if (launchBundle === undefined && !bundle.url && bundle.sha256 === undefined) {
    throw errorWithCode('LAUNCH_ADDON_SOURCE_REQUIRED', 'Provide a Launch Factory directory or a verified bundle.')
  }
  if (typeof bundle.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(bundle.sha256)) {
    throw errorWithCode('LAUNCH_ADDON_SHA256_REQUIRED', 'Provide a 64-character SHA-256 digest for the bundle.')
  }
  const sha256 = bundle.sha256.toLowerCase()
  const cache = '.sitebrew/cache/launch-addon/' + sha256
  const lfDir = resolveSafeWritePath(projectRoot, cache)
  const kind = 'remote-bundle'
  const cachedSource = () => {
    const stat = lstatIfPresent(resolveSafeWritePath(projectRoot, cache))
    if (!stat) return undefined
    if (!stat.isDirectory()) throw unsafePath()
    try { return { kind, lfDir: launcherDirectory(lfDir), sha256, cached: true } } catch (error) {
      if (error.code !== 'LAUNCH_ADDON_SOURCE_INVALID') throw error
      return undefined
    }
  }
  const hit = cachedSource()
  if (hit) return hit
  const { bytes } = await fetchPinnedBytes(bundle.url, { lookup: lookupImpl, request: requestImpl, timeoutMs: 20000,
    maxBytes: bundleLimit, allowLoopback: env.SITEBREW_LAUNCH_ADDON_ALLOW_LOCALHOST === '1' })
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) {
    throw errorWithCode('LAUNCH_ADDON_CHECKSUM_MISMATCH', 'The Launch Add-on bundle digest did not match.')
  }
  const entries = bundleEntries(bytes)
  const temporary = cache + '-' + randomUUID()
  const temporaryDir = ensureSafeDirectory(projectRoot, temporary)
  try {
    for (const [path, data] of entries) {
      if (data === null) ensureSafeDirectory(temporaryDir, path)
      else atomicWriteFileSafe(temporaryDir, path, data)
    }
    launcherDirectory(temporaryDir)
    const concurrent = cachedSource()
    if (concurrent) return concurrent
    const retired = temporary + '-incomplete'
    const oldDir = lstatIfPresent(lfDir) && resolveSafeWritePath(projectRoot, retired)
    if (oldDir) renameSync(resolveSafeWritePath(projectRoot, cache), oldDir)
    try {
      renameSync(temporaryDir, resolveSafeWritePath(projectRoot, cache))
    } catch (error) {
      const winner = cachedSource()
      if (!winner) {
        if (oldDir && !lstatIfPresent(lfDir)) renameSync(oldDir, resolveSafeWritePath(projectRoot, cache))
        throw error
      }
      if (oldDir) removeStage(projectRoot, retired)
      return winner
    }
    if (oldDir) removeStage(projectRoot, retired)
    return { kind, lfDir, sha256, cached: false }
  } finally {
    removeStage(projectRoot, temporary)
  }
}

const aliases = new Map(Object.entries({
  auth: 'signup', account: 'signup', login: 'signup', db: 'signup', database: 'signup', postgres: 'signup',
  billing: 'payments', subscriptions: 'payments', subscription: 'payments', webhooks: 'payments', email: 'inquiry',
}))

export function expandLaunchAddonOutcomes(launchAddons, outcomesCatalog, loopSteps) {
  const invalid = () => errorWithCode('INVALID_LAUNCH_ADDONS', 'Choose supported Launch Add-ons with an available smoke step.')
  if (!Array.isArray(outcomesCatalog?.outcomes) || !Array.isArray(launchAddons) || !launchAddons.length) throw invalid()
  const catalog = new Map(outcomesCatalog.outcomes.map((outcome) => [outcome?.id, outcome]))
  if (catalog.size !== outcomesCatalog.outcomes.length || [...catalog.keys()].some((id) => typeof id !== 'string' || !id)) {
    throw invalid()
  }
  const selected = new Set()
  const add = (id) => {
    if (selected.has(id)) return
    const outcome = catalog.get(id)
    if (!outcome || !Array.isArray(outcome.requires)) throw invalid()
    selected.add(id)
    outcome.requires.forEach(add)
  }
  for (const addon of launchAddons) add(catalog.has(addon) ? addon : aliases.get(addon))
  if (loopSteps && !Object.keys(loopSteps.steps ?? {}).some((id) => selected.has(id))) {
    const baseline = ['signup', 'inquiry'].find((id) => catalog.has(id) && Object.hasOwn(loopSteps.steps ?? {}, id))
    if (!baseline) throw invalid()
    add(baseline)
  }
  return [...selected]
}

function collectFiles(root, directory = '') {
  const base = directory ? resolveSafeWritePath(root, directory) : localDirectory(root)
  const result = []
  if (!lstatIfPresent(base)) return result
  for (const entry of readdirSync(base, { withFileTypes: true })) {
    const path = checkedRelative(directory ? directory + '/' + entry.name : entry.name)
    if (entry.isDirectory()) result.push(...collectFiles(root, path))
    else if (entry.isFile()) result.push(path)
    else throw unsafePath()
  }
  return result
}

const asBytes = (value) => Buffer.isBuffer(value) ? value : Buffer.from(value)
const conflict = (path) => errorWithCode('LAUNCH_ADDON_CONFLICT', 'Launch Add-on output conflicts with an existing site file.', { path })
const isMailto = (value) => /mailto\s*:/i.test(value)
const pageRoute = (path) => path.replace(/\/\([^/]+\)(?=\/)/g, '').replace(/\.[jt]sx?$/, '').normalize('NFC').toLowerCase()

function packageManifest(root) {
  let pkg
  try { pkg = readJson(root, 'package.json') } catch { throw invalidBundle() }
  const stringMap = (value) => isRecord(value) && Object.values(value).every((item) => typeof item === 'string')
  if (!isRecord(pkg) || typeof pkg.name !== 'string' || !pkg.name.trim() ||
      !['dependencies', 'devDependencies', 'scripts'].every((key) => pkg[key] === undefined || stringMap(pkg[key]))) {
    throw invalidBundle()
  }
  return pkg
}

function stagedFiles(root) {
  const paths = collectFiles(root)
  const normalized = new Set()
  for (const path of paths) {
    const key = path.normalize('NFC').toLowerCase()
    if (key.split('/')[0] === '.sitebrew' || normalized.has(key)) throw unsafePath()
    normalized.add(key)
  }
  return Object.fromEntries(paths.map((path) => [path, read(root, path)]))
}

// The repository composer also accepts a Web Factory input contract with a strict file inventory.
function composeInput({ root, stage, lfDir, siteFiles, ir, handoff }) {
  const siteDir = ensureSafeDirectory(root, stage + '/site')
  for (const [path, bytes] of Object.entries(siteFiles)) atomicWriteFileSafe(siteDir, path, bytes, 'utf8')
  const rulesPath = 'scripts/compose/rules.json'
  if (!lstatIfPresent(resolveSafeWritePath(lfDir, rulesPath))) return { siteDir }
  const rules = readJson(lfDir, rulesPath)
  if (!rules.rules?.some(({ kind }) => kind === 'layoutMerge') || !rules.rules?.some(({ kind }) => kind === 'mergeDeps')) {
    return { siteDir }
  }
  const bridge = ensureSafeDirectory(root, stage + '/compose-site')
  const pkg = packageManifest(siteDir)
  const versions = Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })
    .map(([name, range]) => ['node_modules/' + name, { version: range.replace(/^\^/, '') }])
  const inputs = {
    'package.json': siteFiles['package.json'],
    'package-lock.json': JSON.stringify({ packages: Object.fromEntries(versions) }),
    'content/site.json': JSON.stringify({ locale: ir.locale, business: { name: ir.brand.name },
      site: { name: ir.brand.name, url: handoff.siteUrl, locale: ir.locale } }),
    'app/globals.css': siteFiles['app/globals.css'],
    'app/layout.tsx': "import { cn } from '@/lib/utils';\nexport default function Layout() {\n" +
      '  return <html lang={' + JSON.stringify(ir.locale) + '} className={cn("sb-body")} />\n}\n',
  }
  const rootPage = Object.keys(siteFiles).find((path) => /^app\/(?:\([^/]+\)\/)?page\.[jt]sx?$/.test(path))
  if (rootPage) inputs['app/page.tsx'] = siteFiles[rootPage]
  for (const [path, bytes] of Object.entries(inputs)) atomicWriteFileSafe(bridge, path, bytes, 'utf8')
  return { siteDir: bridge, composeBridge: true,
    ...(rootPage && rootPage !== 'app/page.tsx' ? { syntheticPage: 'app/page.tsx' } : {}) }
}

export async function applyLaunchAddon({ projectRoot, projectId, expectedRevision, launchAddons, siteUrl, target,
  launchFactoryDir, launchBundle, billingProvider, name, allowMissingDbPlan = false, registry = projectRegistry,
  nodeVersion = process.versions.node, env = process.env, requestImpl, lookupImpl, smokeRunner, hostedFonts }) {
  const outputMode = 'server'
  const preflight = validateLaunchAddonPreflight({ outputMode, target, launchAddons, nodeVersion, env, allowMissingDbPlan })
  if (!preflight.ok) return { ok: false, summary: 'Launch Add-on preflight found blockers.', nextAction: 'resolve_blockers',
    data: { projectId, outputMode }, blockers: preflight.blockers }
  if (!isRevision(expectedRevision)) throw errorWithCode('INVALID_INPUT', 'Provide the expected project revision.')
  const { kind: sourceKind, lfDir, sha256, cached } = await resolveLaunchFactorySource({
    projectRoot, launchFactoryDir, launchBundle, env, requestImpl, lookupImpl,
  })
  const { ir, manifest } = registry.readProject(projectRoot, expectedRevision)
  const output = buildNextjsOutput({ projectRoot, projectId, ir, manifest, outputMode, siteUrl, registry, env, hostedFonts })
  const catalog = readJson(lfDir, catalogPath)
  const loop = lstatIfPresent(resolveSafeWritePath(lfDir, loopPath)) ? readJson(lfDir, loopPath) : undefined
  const outcomes = expandLaunchAddonOutcomes(launchAddons, catalog, loop)
  if (catalog.outcomes.some(({ id, needs }) => outcomes.includes(id) && needs?.includes('DATABASE_URL'))) {
    const db = validateLaunchAddonPreflight({ outputMode, target, launchAddons: ['db'], nodeVersion, env, allowMissingDbPlan })
    if (!db.ok) return { ok: false, summary: 'Launch Add-on preflight found blockers.', nextAction: 'resolve_blockers',
      data: { projectId, outputMode }, blockers: db.blockers }
  }
  const stage = '.sitebrew/staged-launch/' + randomUUID()
  try {
    const siteFiles = { ...output.files }
    const existing = new Map()
    for (const path of [...collectFiles(projectRoot, 'app').filter(isPage), ...collectFiles(projectRoot, 'components/custom')]) {
      const bytes = read(projectRoot, path)
      existing.set(path, bytes)
      if (isPage(path)) {
        const generated = Object.keys(output.files).find((file) => isPage(file) && pageRoute(file) === pageRoute(path))
        if (generated && generated !== path) delete siteFiles[generated]
      }
      siteFiles[path] = bytes
    }
    const preservedPages = Object.keys(siteFiles).filter(isPage).sort()
    const preservedL2Files = Object.keys(siteFiles).filter(isCustom).sort()
    const preservedRoutes = new Map(preservedPages.map((path) => [pageRoute(path), path]))
    if (preservedRoutes.size !== preservedPages.length) throw errorWithCode('LAUNCH_ADDON_CONFLICT', 'Existing page routes overlap.')
    const { siteDir, composeBridge, syntheticPage } = composeInput({
      root: projectRoot, stage, lfDir, siteFiles, ir, handoff: output.handoff,
    })
    const stagedOutDir = ensureSafeDirectory(projectRoot, stage + '/out')
    const { composeProduct } = await import(pathToFileURL(resolveSafeWritePath(lfDir, composePath)).href)
    if (typeof composeProduct !== 'function') throw invalidBundle()
    await composeProduct({ siteDir, features: { outcomes }, lfDir, to: stagedOutDir, name: name ?? ir.brand.name, billingProvider })
    const composedPaths = collectFiles(stagedOutDir)
    if (syntheticPage && composedPaths.includes(syntheticPage)) removeStage(stagedOutDir, syntheticPage)
    const customPaths = new Map(preservedL2Files.map((path) => [path.normalize('NFC').toLowerCase(), path]))
    const generatedRoutes = new Set()
    for (const path of composedPaths) {
      if (path === syntheticPage) continue
      const original = customPaths.get(path.normalize('NFC').toLowerCase())
      if (original && (original !== path || !asBytes(siteFiles[original]).equals(read(stagedOutDir, path)))) throw conflict(path)
      if (isPage(path)) {
        const route = pageRoute(path)
        if ((preservedRoutes.has(route) && preservedRoutes.get(route) !== path) || generatedRoutes.has(route)) throw conflict(path)
        generatedRoutes.add(route)
      }
    }
    for (const [path, bytes] of Object.entries(siteFiles)) {
      if (composeBridge && path === 'next.config.mjs' && composedPaths.includes('next.config.ts')) continue
      const targetFile = lstatIfPresent(resolveSafeWritePath(stagedOutDir, path))
      if (!targetFile || isPage(path)) atomicWriteFileSafe(stagedOutDir, path, bytes, 'utf8')
    }
    const inspect = () => {
      packageManifest(stagedOutDir)
      const allFiles = stagedFiles(stagedOutDir)
      for (const path of [...preservedPages, ...preservedL2Files]) {
        if (!allFiles[path]?.equals(asBytes(siteFiles[path]))) throw conflict(path)
      }
      const pages = Object.entries(allFiles).filter(([path]) => isPage(path)).map(([, bytes]) => bytes.toString('utf8'))
      const custom = preservedL2Files.map((path) => allFiles[path].toString('utf8'))
      if ([...pages, ...custom, JSON.stringify(output.documents)].some(isMailto)) {
        throw errorWithCode('LAUNCH_ADDON_SMOKE_FAILED', 'Launch Add-on pages cannot contain mailto links.')
      }
      const truth = runTruthGate(ir, [pages, custom, output.documents], { env })
      if (!truth.ok) throw errorWithCode('LAUNCH_ADDON_SMOKE_FAILED', 'Launch Add-on output did not pass the Truth Gate.', truth)
      return allFiles
    }
    let filesToWrite = inspect()
    if (smokeRunner) {
      try {
        const result = await smokeRunner({ stagedOutDir, outcomes: [...outcomes], preservedPages: [...preservedPages],
          preservedL2Files: [...preservedL2Files] })
        if (result?.ok === false) throw new Error('Smoke check failed')
      } catch {
        throw errorWithCode('LAUNCH_ADDON_SMOKE_FAILED', 'The staged smoke runner reported a failure.')
      }
      filesToWrite = inspect()
    }
    for (const [path, bytes] of existing) {
      if (!read(projectRoot, path).equals(bytes)) throw conflict(path)
      if (!manifest.fileOwnership[path] || manifest.fileOwnership[path].owner === 'user') delete filesToWrite[path]
    }
    analyzeOwnershipConflicts({ projectRoot, manifest, files: filesToWrite, allowCustom: true })
    const ownerByPath = Object.fromEntries(preservedL2Files.filter((path) => Object.hasOwn(filesToWrite, path))
      .map((path) => [path, 'custom']))
    const launchAddon = { ...launchAddonManifest({ projectRoot, launchAddons, manifest, files: siteFiles,
      launchFactoryDir: sourceKind === 'local' ? lfDir : null }),
      applied: true, sourceKind, sha256, cached, outcomes, preservedPages, preservedL2Files, smokePassed: true }
    const state = registry.commitRevision({ projectRoot, expectedRevision, nextIR: ir, outputMode, filesToWrite,
      ownerByPath, compilation: { handoff: output.handoff, launchAddon }, summary: 'Apply Launch Add-on' })
    return { ok: true, summary: 'Launch Add-on applied.', nextAction: 'review_output', blockers: [],
      data: { projectId, revision: state.ir.revision, outputMode, routes: output.handoff.routes,
        writtenFiles: Object.keys(filesToWrite), truthGate: output.truthGate, launchAddon } }
  } finally {
    removeStage(projectRoot, stage)
  }
}
