
import { randomUUID } from 'node:crypto'
import {
  closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readSync,
  realpathSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, parse, relative, resolve, sep, win32 } from 'node:path'

export const DEFAULT_MAX_BYTES = 64 * 1024 * 1024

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

// Walk from the volume down so lstat never intentionally traverses a junction.
function walk(target, { create = false } = {}) {
  const volume = parse(target).root
  const parts = relative(volume, target).split(sep).filter(Boolean)
  let deepest = volume
  let cursor = volume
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
  walk(target, { create })
  if (!lstatSync(target).isDirectory()) throw refuse('notDirectory', 'Expected a local directory.')
  return realpathSync.native(target)
}

export function resolveSafeWritePath(root, relOrAbsPath) {
  const rootPath = localPath(root)
  const canonicalRoot = localDirectory(rootPath)
  if (typeof relOrAbsPath !== 'string' || !relOrAbsPath.trim()) {
    throw refuse('empty', 'A target path is required.')
  }

  const absolute = isAbsolute(relOrAbsPath) || win32.isAbsolute(relOrAbsPath) || /^[a-z]:/i.test(relOrAbsPath)
  if (!absolute && !isSafeRelativePath(relOrAbsPath)) {
    throw refuse('invalidName', 'Expected an unambiguous relative path.')
  }
  const path = absolute ? localPath(relOrAbsPath) : join(rootPath, ...relOrAbsPath.split(/[\\/]/))
  if (!inside(rootPath, path) && !inside(canonicalRoot, path)) throw refuse('outside', 'Path is outside its root.')
  const deepest = walk(path)
  const ancestor = realpathSync.native(deepest)
  if (relative(canonicalRoot, ancestor) !== '' && !inside(canonicalRoot, ancestor)) {
    throw refuse('outside', 'Canonical path is outside its root.')
  }
  return join(ancestor, relative(deepest, path))
}

export function ensureSafeDirectory(root, target) {
  const path = resolveSafeWritePath(root, target)
  walk(path, { create: true })
  return resolveSafeWritePath(root, path)
}

export function atomicWriteFileSafe(root, targetPath, content, encoding) {
  const target = resolveSafeWritePath(root, targetPath)
  const parent = dirname(target)
  if (relative(localDirectory(root), parent) !== '') ensureSafeDirectory(root, parent)
  const temp = join(parent, '.sitebrew-' + randomUUID() + '.tmp')
  let created = false
  try {
    const fd = openSync(resolveSafeWritePath(root, temp), 'wx', 0o600)
    created = true
    try {
      writeFileSync(fd, content, encoding)
    } finally {
      closeSync(fd)
    }
    renameSync(resolveSafeWritePath(root, temp), resolveSafeWritePath(root, target))
    created = false
  } finally {
    if (created) safeRemoveFile(root, temp)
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

  // Windows fstat can report a different volume ID or a zero inode.
  // Require the path metadata to agree across both lstat calls.
  return !!after && !after.isSymbolicLink() && after.isFile() &&
    after.dev === before.dev && after.ino === before.ino && after.size === before.size &&
    after.mtimeNs === before.mtimeNs && after.birthtimeNs === before.birthtimeNs &&
    stat.size === before.size && stat.mtimeNs === before.mtimeNs &&
    stat.birthtimeNs === before.birthtimeNs &&
    (stat.ino === 0n || before.ino === 0n || stat.ino === before.ino)
}

function openChecked(p, { root, maxBytes = DEFAULT_MAX_BYTES, magic } = {}) {
  const file = root === undefined ? localPath(p) : resolveSafeWritePath(root, p)
  walk(file)
  const before = lstatSync(file, { bigint: true })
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
