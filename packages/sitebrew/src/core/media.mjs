import { extname } from 'node:path'
import { isSafeRelativePath, readLocalInputFile } from './safe-path.mjs'

const types = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.svg': 'image/svg+xml' }

export function mediaType(path) {
  if (!isSafeRelativePath(path) || path.split(/[\\/]/).some((part) => part.toLowerCase() === '.sitebrew')) return
  return types[extname(path).toLowerCase()]
}

export function readMediaAsset(asset, projectRoot, mediaRoot) {
  const root = asset.source === 'custom-media' && !asset.projectCopy ? mediaRoot ?? projectRoot : projectRoot
  try {
    return readLocalInputFile(asset.path, { root })
  } catch (error) {
    if (error.code !== 'ENOENT' || !/^sitebrew-media\/[a-f\d]{64}\.svg$/.test(asset.fallbackPath ?? '') ||
        !['cc0', 'brand-svg'].includes(asset.source)) throw error
    return readLocalInputFile(asset.fallbackPath, { root: projectRoot })
  }
}
