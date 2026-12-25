import { extname } from 'node:path'
import { stripImageMetadata } from './image-metadata.mjs'
import { isSafeRelativePath, readLocalInputFile } from './safe-path.mjs'

const types = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.svg': 'image/svg+xml' }

export function mediaType(path) {
  if (!isSafeRelativePath(path) || path.split(/[\\/]/).some((part) => part.toLowerCase() === '.sitebrew')) return
  return types[extname(path).toLowerCase()]
}

export function readMediaAsset(asset, projectRoot, mediaRoot) {
  const root = asset.source === 'custom-media' && !asset.projectCopy ? mediaRoot ?? projectRoot : projectRoot
  // Every published or previewed picture passes here, so location and camera data never leave the project.
  return stripImageMetadata(readLocalInputFile(asset.path, { root }))
}
