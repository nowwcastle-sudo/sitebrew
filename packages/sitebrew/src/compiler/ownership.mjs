import { createHash } from 'node:crypto'
import { isSafeRelativePath, lstatIfPresent, readLocalInputFile, resolveSafeWritePath } from '../core/safe-path.mjs'

export function analyzeOwnershipConflicts({ projectRoot, manifest, files, allowCustom = false }) {
  const paths = Array.isArray(files) ? files.map((item) => typeof item === 'string' ? item : item.path) : Object.keys(files)
  const ownership = manifest?.fileOwnership ?? {}
  const conflicts = []
  for (const supplied of paths) {
    if (!isSafeRelativePath(supplied) || supplied.split(/[\\/]/)[0].toLowerCase() === '.sitebrew') {
      throw Object.assign(new Error('Use a project-relative path outside .sitebrew.'), { code: 'UNSAFE_PATH' })
    }
    const path = supplied.replaceAll('\\', '/')
    const entry = Object.hasOwn(ownership, path) ? ownership[path] : undefined
    if (entry?.owner === 'user' || (entry?.owner === 'custom' && !allowCustom)) {
      conflicts.push({ path, reason: entry.owner })
      continue
    }
    const stat = lstatIfPresent(resolveSafeWritePath(projectRoot, path))
    if (!entry && stat) conflicts.push({ path, reason: 'unowned' })
    if (entry?.owner === 'generated' && path === 'tsconfig.json' && stat?.isFile()) continue
    if (entry && (!stat?.isFile() ||
        createHash('sha256').update(readLocalInputFile(path, { root: projectRoot })).digest('hex') !== entry.sha256)) {
      conflicts.push({ path, reason: stat ? 'hash_drift' : 'missing' })
    }
  }
  if (conflicts.length) {
    throw Object.assign(new Error('One or more files cannot be overwritten by Sitebrew.'),
      { code: 'FILE_OWNERSHIP_CONFLICT', details: { conflicts } })
  }
}
