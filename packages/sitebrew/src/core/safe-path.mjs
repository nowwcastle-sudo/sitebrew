import { randomUUID } from 'node:crypto'
import {
  closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readSync,
  realpathSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, parse, relative, resolve, sep, win32 } from 'node:path'

export const DEFAULT_MAX_BYTES = 64 * 1024 * 1024
const ROOT_CACHE_MAX = 64
const verifiedRoots = new Map()

export function isNetworkOrDevicePath(p) {
  return typeof p === 'string' && /^(?:[\\/]{2}|[\\/]\?\?[\\/])/.test(p)
}

export function isWindowsReservedName(p) {
  const name = typeof p === 'string' ? p.split(/[\\/]/).at(-1) : ''
  return /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])$/i.test(name.split(/[.:]/)[0].trimEnd())
}

function safePart(part) {
  return part !== '' && !/[<>:"|?*\x00-\x1f]|[. ]$/.test(part) && !isWindowsReservedName(part)
}

export function isSafeRelativePath(p) {
  return typeof p === 'string' && p.split(/[\\/]/).every(safePart)
}

const refuse = (reason, message) => Object.assign(new Error(message), { code: 'UNSAFE_PATH', reason })

function localPath(p) {
  if (typeof p !== 'string' || !p.trim()) throw refuse('empty', 'A local path is required.')
  if (isNetworkOrDevicePath(p)) throw refuse('networkPath', 'Network and device paths are forbidden.')
  const drive = /^[a-z]:/i.test(p)
  if ((drive && (sep !== '\\' || !/^[a-z]:[\\/]/i.test(p))) ||
      (sep !== '\\' && p.includes('\\')) || (sep === '\\' && !drive && /^[\\/]/.test(p))) {
    throw refuse('outside', 'Use an unambiguous local path.')
  }
  const parts = (drive ? p.slice(2) : p).split(/[\\/]/).filter(Boolean)
  if (parts.some((part) => part !== '.' && !safePart(part))) {
    throw refuse('invalidName', 'Path contains an unsafe component.')
  }
  const target = resolve(p)
  if (isNetworkOrDevicePath(target)) throw refuse('networkPath', 'Network and device paths are forbidden.')
  return target
}

export function lstatIfPresent(p) {
  try {
    return lstatSync(p, { bigint: true })
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

function inside(root, target) {
  const rel = relative(root, target)
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel)
}

function walkSegments(base, target, { create = false } = {}) {
  const parts = relative(base, target).split(sep).filter(Boolean)
  let deepest = base
  let cursor = base
  for (const part of parts) {
    cursor = join(cursor, part)
    let stat = lstatIfPresent(cursor)
    if (!stat && create) {
      try {
        mkdirSync(cursor)
      } catch (error) {
        if (error.code !== 'EEXIST') throw error
      }
      stat = lstatSync(cursor, { bigint: true })
    }
    if (!stat) break
    if (stat.isSymbolicLink()) throw refuse('link', 'Symbolic links and junctions are forbidden.')
    if ((cursor !== target || create) && !stat.isDirectory()) {
      throw refuse('notDirectory', 'A path ancestor is not a directory.')
    }
    deepest = cursor
  }
  return deepest
}

function walk(target, options) {
  return walkSegments(parse(target).root, target, options)
}

function resolveVerifiedRoot(target, { create = false } = {}) {
  if (!create) {
    const cached = verifiedRoots.get(target)
    if (cached) {
      const stat = lstatIfPresent(target)
      if (stat && !stat.isSymbolicLink() && stat.isDirectory() &&
          stat.dev === cached.dev && stat.ino === cached.ino && stat.birthtimeNs === cached.birthtimeNs) {
        return cached.canonicalRoot
      }
      verifiedRoots.delete(target)
    }
  }
  walk(target, { create })
  const stat = lstatSync(target, { bigint: true })
  if (stat.isSymbolicLink()) throw refuse('link', 'Symbolic links and junctions are forbidden.')
  if (!stat.isDirectory()) throw refuse('notDirectory', 'Expected a local directory.')
  const canonicalRoot = realpathSync.native(target)
  if (verifiedRoots.size >= ROOT_CACHE_MAX) verifiedRoots.delete(verifiedRoots.keys().next().value)
  verifiedRoots.set(target, { canonicalRoot, dev: stat.dev, ino: stat.ino, birthtimeNs: stat.birthtimeNs })
  return canonicalRoot
}

export function assertNoLinkInPath(p, { stopAt } = {}) {
  const target = localPath(p)
  if (stopAt !== undefined) {
    const root = localPath(stopAt)
    if (target !== root && !inside(root, target)) throw refuse('outside', 'Path is outside its root.')
  }
  walk(target)
}

export function realInside(root, p) {
  try {
    const target = resolveSafeWritePath(root, p)
    return inside(localDirectory(root), realpathSync.native(target))
  } catch {
    return false
  }
}

export function localDirectory(p, { create = false } = {}) {
  const target = localPath(p)
  return resolveVerifiedRoot(target, { create })
}

export function resolveSafeWritePath(root, relOrAbsPath) {
  const rootPath = localPath(root)
  const canonicalRoot = resolveVerifiedRoot(rootPath)
  if (typeof relOrAbsPath !== 'string' || !relOrAbsPath.trim()) {
    throw refuse('empty', 'A target path is required.')
  }

  const absolute = isAbsolute(relOrAbsPath) || win32.isAbsolute(relOrAbsPath) || /^[a-z]:/i.test(relOrAbsPath)
  if (!absolute && !isSafeRelativePath(relOrAbsPath)) {
    throw refuse('invalidName', 'Expected an unambiguous relative path.')
  }
  const path = absolute ? localPath(relOrAbsPath) : join(rootPath, ...relOrAbsPath.split(/[\\/]/))
  const underRawRoot = inside(rootPath, path)
  if (!underRawRoot && !inside(canonicalRoot, path)) throw refuse('outside', 'Path is outside its root.')
  const walkBase = underRawRoot ? rootPath : canonicalRoot
  const deepest = walkSegments(walkBase, path)
  const ancestor = deepest === rootPath ? canonicalRoot : realpathSync.native(deepest)
  if (relative(canonicalRoot, ancestor) !== '' && !inside(canonicalRoot, ancestor)) {
    throw refuse('outside', 'Canonical path is outside its root.')
  }
  return join(ancestor, relative(deepest, path))
}

export function ensureSafeDirectory(root, target) {
  const rootPath = localPath(root)
  const canonicalRoot = resolveVerifiedRoot(rootPath)
  const path = resolveSafeWritePath(rootPath, target)
  const walkBase = inside(rootPath, path) ? rootPath : canonicalRoot
  walkSegments(walkBase, path, { create: true })
  return resolveSafeWritePath(rootPath, path)
}

export function atomicWriteFileSafe(root, targetPath, content, encoding) {
  const target = resolveSafeWritePath(root, targetPath)
  const parent = dirname(target)
  if (!lstatIfPresent(parent)?.isDirectory()) ensureSafeDirectory(root, parent)
  const temp = join(parent, '.sitebrew-' + randomUUID() + '.tmp')
  const verifiedTemp = resolveSafeWritePath(root, temp)
  let created = false
  try {
    const fd = openSync(verifiedTemp, 'wx', 0o600)
    created = true
    try {
      writeFileSync(fd, content, encoding)
    } finally {
      closeSync(fd)
    }
    renameSync(resolveSafeWritePath(root, verifiedTemp), resolveSafeWritePath(root, target))
    created = false
  } finally {
    if (created) safeRemoveFile(root, verifiedTemp)
  }
}

export function safeRemoveFile(root, targetPath) {
  const target = resolveSafeWritePath(root, targetPath)
  const stat = lstatIfPresent(target)
  if (!stat) return false
  if (!stat.isFile()) throw refuse('notFile', 'Expected a regular file.')
  unlinkSync(target)
  return true
}

export function sameOpenedFile(before, stat, after, platform = process.platform) {
  if (!stat.isFile()) return false
  if (platform !== 'win32') return stat.dev === before.dev && stat.ino === before.ino

  return !!after && !after.isSymbolicLink() && after.isFile() &&
    after.dev === before.dev && after.ino === before.ino && after.size === before.size &&
    after.mtimeNs === before.mtimeNs && after.birthtimeNs === before.birthtimeNs &&
    stat.size === before.size && stat.mtimeNs === before.mtimeNs &&
    stat.birthtimeNs === before.birthtimeNs &&
    (stat.ino === 0n || before.ino === 0n || stat.ino === before.ino)
}

function openChecked(p, { root, maxBytes = DEFAULT_MAX_BYTES, magic } = {}) {
  const file = root === undefined ? localPath(p) : resolveSafeWritePath(root, p)
  if (root === undefined) walk(file)
  const before = lstatSync(file, { bigint: true })
  if (before.isSymbolicLink()) throw refuse('link', 'Symbolic links and junctions are forbidden.')
  if (!before.isFile()) throw refuse('notFile', 'Expected a regular file.')
  const flags = process.platform === 'win32'
    ? constants.O_RDONLY
    : constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
  const fd = openSync(file, flags)
  try {
    const stat = fstatSync(fd, { bigint: true })
    if (!stat.isFile()) throw refuse('notFile', 'Expected a regular file.')
    const after = process.platform === 'win32' ? lstatSync(file, { bigint: true }) : undefined
    if (!sameOpenedFile(before, stat, after, process.platform)) {
      throw refuse('swapped', 'File changed before opening.')
    }
    const size = Number(stat.size)
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0 || size > maxBytes) {
      throw refuse('tooLarge', 'File exceeds the size limit.')
    }
    if (magic !== undefined) {
      const expected = Buffer.isBuffer(magic) ? magic : Buffer.from(String(magic), 'latin1')
      const bytes = Buffer.alloc(expected.length)
      if (readInto(fd, bytes) !== bytes.length || !bytes.equals(expected)) {
        throw refuse('magic', 'File signature does not match.')
      }
    }
    return { fd, size }
  } catch (error) {
    closeSync(fd)
    throw error
  }
}

function readInto(fd, buffer) {
  let offset = 0
  while (offset < buffer.length) {
    const count = readSync(fd, buffer, offset, buffer.length - offset, offset)
    if (count === 0) break
    offset += count
  }
  return offset
}

export function statLocalInputFile(p, opts) {
  const { fd, size } = openChecked(p, opts)
  closeSync(fd)
  return { size }
}

export function readLocalInputFile(p, opts) {
  const { fd, size } = openChecked(p, opts)
  try {
    const bytes = Buffer.alloc(size)
    return bytes.subarray(0, readInto(fd, bytes))
  } finally {
    closeSync(fd)
  }
}
