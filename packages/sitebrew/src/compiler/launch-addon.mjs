import { readdirSync } from 'node:fs'
import { COMPILER_VERSION } from '../core/project.mjs'
import { atLeast } from '../core/preflight.mjs'
import { lstatIfPresent, resolveSafeWritePath } from '../core/safe-path.mjs'

const staticTargets = ['cloudflare-pages', 'github-pages', 'netlify']
const databaseAddon = /(?:^|[./_-])(?:db|database|postgres|auth|billing)(?:$|[./_-])/i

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

export function launchAddonManifest({ projectRoot, launchAddons, manifest, files }) {
  const isPage = (path) => /^app\/(?:.*\/)?page\.[jt]sx?$/.test(path)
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
    bundle: { path: 'launch-factory', ref: 'v' + COMPILER_VERSION },
    launchAddons: [...new Set(launchAddons)],
    composeProduct: { entry: 'launch-factory/scripts/compose/compose-product.mjs', export: 'composeProduct',
      merge: 'staged', requiresMigrationPlan: launchAddons.some((addon) => databaseAddon.test(addon)) },
    preservePaths,
  }
}
