
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, parse } from 'node:path'
import test from 'node:test'
import {
  assertNoLinkInPath, atomicWriteFileSafe, isNetworkOrDevicePath, isSafeRelativePath, isWindowsReservedName,
  readLocalInputFile, realInside, resolveSafeWritePath, safeRemoveFile, sameOpenedFile, statLocalInputFile,
} from '../src/core/safe-path.mjs'
import { ProjectRegistry } from '../src/core/project.mjs'
import { composeSiteIRFromBrief } from '../src/core/ir.mjs'
import { withTemp } from './helpers.mjs'

test('sameOpenedFile requires matching POSIX identity and checks Windows path and handle metadata', () => {
  const before = {
    dev: 1n, ino: 2n, size: 3n, mtimeNs: 4n, birthtimeNs: 5n,
    isFile: () => true,
    isSymbolicLink: () => false,
  }
  const after = { ...before }
  const stat = { ...before, dev: 6n }

  assert.equal(sameOpenedFile(before, before, undefined, 'linux'), true)
  assert.equal(sameOpenedFile(before, stat, undefined, 'linux'), false, 'changed device')
  assert.equal(sameOpenedFile(before, { ...before, ino: 7n }, undefined, 'linux'), false, 'changed inode')

  assert.equal(sameOpenedFile(before, stat, after, 'win32'), true, 'different handle device')
  assert.equal(sameOpenedFile(before, { ...stat, ino: 0n }, after, 'win32'), true, 'zero handle inode')
  const zeroInodePath = { ...before, ino: 0n }
  assert.equal(sameOpenedFile(zeroInodePath, stat, { ...zeroInodePath }, 'win32'), true, 'zero path inode')
  assert.equal(sameOpenedFile(before, stat, undefined, 'win32'), false, 'missing path stats')

  for (const field of ['dev', 'ino', 'size', 'mtimeNs', 'birthtimeNs']) {
    assert.equal(sameOpenedFile(before, stat, { ...after, [field]: 7n }, 'win32'), false, `changed path ${field}`)
  }
  for (const field of ['ino', 'size', 'mtimeNs', 'birthtimeNs']) {
    assert.equal(sameOpenedFile(before, { ...stat, [field]: 7n }, after, 'win32'), false, `changed handle ${field}`)
  }
  assert.equal(sameOpenedFile(before, stat, { ...after, isSymbolicLink: () => true }, 'win32'), false, 'path is a link')
  assert.equal(sameOpenedFile(before, stat, { ...after, isFile: () => false }, 'win32'), false, 'path is not a file')
  assert.equal(sameOpenedFile(before, { ...stat, isFile: () => false }, after, 'win32'), false, 'handle is not a file')
})

test('write and delete require a local root and reject unsafe path spellings', async () => withTemp((dir) => {
  const unsafe = { code: 'UNSAFE_PATH' }
  const root = join(dir, 'project')
  mkdirSync(root)
  for (const path of ['\\\\server\\share', '//host/share', '\\??\\C:\\file', '\\\\.\\pipe\\server', '\\\\?\\C:\\file']) {
    assert.equal(isNetworkOrDevicePath(path), true)
    assert.throws(() => resolveSafeWritePath(root, path), unsafe)
    assert.throws(() => resolveSafeWritePath(path, 'local'), unsafe)
    assert.throws(() => statLocalInputFile(path), unsafe)
  }
  const otherDrive = parse(root).root.toUpperCase().startsWith('Q:') ? 'R:' : 'Q:'
  for (const path of ['../file', 'dir/../../file', 'a\\..\\file', 'x\0y', 'CON.txt', 'dir/NUL', 'dir/PrN.data',
    'COM1/file', 'lpt9.log', 'file:stream', 'x. ', otherDrive + '\\elsewhere.txt', 'C:ambiguous']) {
    assert.equal(isSafeRelativePath(path), false, path)
    assert.throws(() => resolveSafeWritePath(root, path), unsafe, path)
  }
  assert.equal(isWindowsReservedName('some/AUX.txt'), true)
  assert.equal(isWindowsReservedName('serial/COM10.txt'), false)
  assert.throws(() => resolveSafeWritePath(root, dir), unsafe)
  assert.throws(() => atomicWriteFileSafe(undefined, 'file.txt', 'blocked'), unsafe)
  assert.throws(() => safeRemoveFile('', 'file.txt'), unsafe)
}))

test('safe write creates missing descendants, reads verified bytes and deletes only files', async () => withTemp((dir) => {
  const target = join(dir, 'new', 'nested', 'local.bin')
  assert.equal(resolveSafeWritePath(dir, 'new\\nested\\local.bin'), target)
  assert.equal(realInside(dir, target), false)
  atomicWriteFileSafe(dir, target, Buffer.from('MAGICdata'))
  assert.equal(realInside(dir, target), true)
  assert.equal(statLocalInputFile(target, { root: dir, magic: 'MAGIC' }).size, 9)
  assert.equal(readLocalInputFile(target, { root: dir }).toString(), 'MAGICdata')
  assert.throws(() => readLocalInputFile(target, { root: dir, maxBytes: 4 }), { reason: 'tooLarge' })
  assert.throws(() => readLocalInputFile(target, { root: dir, magic: 'DIFFERENT' }), { reason: 'magic' })
  assert.throws(() => safeRemoveFile(dir, 'new/nested'), { reason: 'notFile' })
  assert.equal(safeRemoveFile(dir, target), true)
  assert.equal(safeRemoveFile(dir, target), false)
}))

test('symlink or junction ancestors cannot be read, registered, written or removed', async () => withTemp((dir) => {
  const root = join(dir, 'project')
  const outside = join(dir, 'outside')
  mkdirSync(root)
  mkdirSync(outside)
  const target = join(outside, 'keep.txt')
  writeFileSync(target, 'keep')
  const link = join(root, 'link')
  symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir')
  assert.throws(() => assertNoLinkInPath(join(link, 'keep.txt')), { reason: 'link' })
  assert.throws(() => readLocalInputFile(join(link, 'keep.txt'), { root }), { reason: 'link' })
  assert.throws(() => atomicWriteFileSafe(root, 'link/not-created.txt', 'blocked'), { reason: 'link' })
  assert.throws(() => safeRemoveFile(root, 'link/keep.txt'), { reason: 'link' })
  assert.throws(() => new ProjectRegistry().registerProject({ projectDir: link }), { reason: 'link' })
  assert.equal(existsSync(join(outside, 'not-created.txt')), false)
  assert.equal(readFileSync(target, 'utf8'), 'keep')
}))

test('undo validates all snapshot entries before changing any live file', async () => withTemp((dir) => {
  const root = join(dir, 'project')
  const registry = new ProjectRegistry()
  const { projectId, projectRoot } = registry.registerProject({ projectDir: root, create: true })
  const ir = composeSiteIRFromBrief({ projectId, brief: { name: 'Solbit Studio' } })
  registry.commitRevision({ projectRoot, expectedRevision: 0, nextIR: ir, filesToWrite: { 'copy.txt': 'one' } })
  registry.commitRevision({ projectRoot, expectedRevision: 1, nextIR: ir, filesToWrite: { 'copy.txt': 'two' } })
  const metaPath = join(root, '.sitebrew', 'snapshots', '1', 'meta.json')
  const metadata = JSON.parse(readFileSync(metaPath, 'utf8'))
  const outside = join(dir, 'keep.txt')
  writeFileSync(outside, 'keep')
  metadata.files.push({ path: '../keep.txt', existed: false })
  writeFileSync(metaPath, JSON.stringify(metadata))
  assert.throws(() => registry.undoRevision({ projectRoot, expectedRevision: 2 }), { code: 'UNSAFE_PATH' })
  assert.equal(registry.readProject(projectRoot).ir.revision, 2)
  assert.equal(readFileSync(join(root, 'copy.txt'), 'utf8'), 'two')
  assert.equal(readFileSync(outside, 'utf8'), 'keep')
}))
