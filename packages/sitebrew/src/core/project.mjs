
import { createHash, randomUUID } from 'node:crypto'
import { closeSync, openSync, readFileSync } from 'node:fs'
import { relative, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import {
  atomicWriteFileSafe, ensureSafeDirectory, isSafeRelativePath, localDirectory, lstatIfPresent,
  readLocalInputFile, resolveSafeWritePath, safeRemoveFile,
} from './safe-path.mjs'
import { CANDIDATE_IDS, describeIrErrors, isRecord, isRevision, nonempty, resolveCandidate, SCHEMA_VERSION, validateSiteIR } from './ir.mjs'
import { migrateIR, migrateManifest } from './migration.mjs'
import { runTruthGate } from './truth.mjs'
import { isHeroRegion, resolveHeroTopology } from '../compiler/topologies/index.mjs'

export const COMPILER_VERSION = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version
export const PIN_STATUSES = ['open', 'acked', 'stale']
const MANIFEST_PATH = '.sitebrew/project.json'
const IR_PATH = '.sitebrew/site.ir.json'
const PINS_PATH = '.sitebrew/pins.json'
const APPROVALS_PATH = '.sitebrew/approvals.json'
const LAUNCH_PATH = '.sitebrew/launch-addon.json'
const GITIGNORE_PATH = '.sitebrew/.gitignore'
const GITIGNORE_CONTENT = 'qa-lessons.jsonl\napprovals.json\nturn_receipt.json\n*.tmp\n'
const SNAPSHOTS = '.sitebrew/snapshots'
const LOCK_PATH = '.sitebrew/write.lock'
const hash = (data) => createHash('sha256').update(data).digest('hex')
export const errorWithCode = (code, message, details) => Object.assign(new Error(message), { code, details })

function readBytes(root, path) {
  const target = resolveSafeWritePath(root, path)
  if (!lstatIfPresent(target)) return null
  return readLocalInputFile(target, { root })
}

function readJSON(root, path) {
  const bytes = readBytes(root, path)
  if (bytes === null) return null
  try {
    return JSON.parse(bytes.toString('utf8'))
  } catch {
    throw errorWithCode('PROJECT_STATE_INVALID', 'Project JSON is malformed.', { path })
  }
}

const json = (value) => JSON.stringify(value, null, 2) + '\n'
const writeJSON = (root, path, value) => atomicWriteFileSafe(root, path, json(value), 'utf8')
const writeBytes = (root, path, bytes) => bytes === null ? safeRemoveFile(root, path) : atomicWriteFileSafe(root, path, bytes)
const snapshotPath = (revision) => SNAPSHOTS + '/' + revision

export function ensureSitebrewGitignore(projectRoot, { env = process.env, onlyIfDirExists = false } = {}) {
  const sbDir = resolveSafeWritePath(projectRoot, '.sitebrew')
  const exists = Boolean(lstatIfPresent(sbDir)?.isDirectory())
  if (onlyIfDirExists && !exists) return false
  if (!exists && (env?.CI === '1' || env?.CI === 'true')) return false
  if (!exists) ensureSafeDirectory(projectRoot, '.sitebrew')
  const ignoreFile = resolveSafeWritePath(projectRoot, GITIGNORE_PATH)
  if (!lstatIfPresent(ignoreFile)) atomicWriteFileSafe(projectRoot, GITIGNORE_PATH, GITIGNORE_CONTENT, 'utf8')
  return true
}

function assertIR(ir) {
  const { valid, errors } = validateSiteIR(ir)
  if (!valid) throw errorWithCode('INVALID_SITE_IR', describeIrErrors(errors), { errors })
}

function assertManifest(manifest, projectId) {
  if (!isRecord(manifest) || manifest.schemaVersion !== SCHEMA_VERSION || manifest.projectId !== projectId ||
      manifest.irPath !== IR_PATH || !isRevision(manifest.revision) || !['static', 'server'].includes(manifest.outputMode) ||
      !isRecord(manifest.fileOwnership) || !isRecord(manifest.handoff?.optbrew) ||
      (manifest.deployments !== undefined && !Array.isArray(manifest.deployments))) {
    throw errorWithCode('PROJECT_STATE_INVALID', 'The project manifest is inconsistent.')
  }
}

function manifestFor(project, ir, previous, fileOwnership, outputMode) {
  const { allowExternalPublish: truthGatePassed } = runTruthGate(ir)
  const handoff = {
    siteDir: '.', locale: ir.locale, locales: ir.locales ?? [ir.locale],
    routes: ir.pages.map(({ route }) => route), brandEntity: { name: ir.brand.name, archetypePreset: ir.archetypePreset },
    verifiedFacts: ir.verifiedFacts, readyForAudit: false, truthGatePassed,
  }
  const manifest = {
    ...previous, schemaVersion: SCHEMA_VERSION, compilerVersion: COMPILER_VERSION, projectId: project.projectId,
    irPath: IR_PATH, revision: ir.revision, outputMode: outputMode ?? previous?.outputMode ?? project.outputMode, fileOwnership,
    handoff: { optbrew: handoff },
  }
  delete manifest.restoredFromRevision
  return manifest
}

const lockWait = new Int32Array(new SharedArrayBuffer(4))

function withLock(root, action) {
  let fd
  const delays = [20, 40, 80, 120, 120]
  for (let attempt = 0; ; attempt++) {
    try {
      fd = openSync(resolveSafeWritePath(root, LOCK_PATH), 'wx', 0o600)
      break
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      if (attempt === delays.length) throw errorWithCode('PROJECT_BUSY', 'Another writer holds the project lock.')
      Atomics.wait(lockWait, 0, 0, delays[attempt])
    }
  }
  try {
    return action()
  } finally {
    closeSync(fd)
    safeRemoveFile(root, LOCK_PATH)
  }
}

function projectFile(root, path) {
  if (!isSafeRelativePath(path) || path.split(/[\\/]/)[0].toLowerCase() === '.sitebrew') {
    throw errorWithCode('UNSAFE_PATH', 'Use a project-relative path outside .sitebrew.')
  }
  const target = resolveSafeWritePath(root, path)
  const normalized = relative(root, target).split(sep).join('/')
  if (normalized.split('/')[0].toLowerCase() === '.sitebrew') {
    throw errorWithCode('UNSAFE_PATH', 'The project target resolves inside .sitebrew.')
  }
  const stat = lstatIfPresent(target)
  if (stat && !stat.isFile()) throw errorWithCode('UNSAFE_PATH', 'The project target must be a regular file.')
  return normalized
}

function checkDistinct(paths) {
  const sorted = [...paths].map((path) => path.normalize('NFC').toLowerCase()).sort()
  for (const [index, path] of sorted.entries()) {
    if (index && path === sorted[index - 1]) throw errorWithCode('UNSAFE_PATH', 'Duplicate project file path.')
  }
  const names = new Set(sorted)
  for (const path of names) {
    const parts = path.split('/')
    parts.pop()
    while (parts.length) {
      if (names.has(parts.join('/'))) throw errorWithCode('UNSAFE_PATH', 'Overlapping project file paths.')
      parts.pop()
    }
  }
}

function changesFor(root, files) {
  const entries = Array.isArray(files) ? files.map(({ path, content }) => [path, content]) : Object.entries(files)
  const changes = entries.map(([path, content]) => {
    if (typeof content !== 'string' && !Buffer.isBuffer(content) && !(content instanceof Uint8Array)) {
      throw errorWithCode('INVALID_INPUT', 'File content must be text or bytes.')
    }
    const target = projectFile(root, path)
    return [target, Buffer.from(content)]
  })
  checkDistinct(changes.map(([path]) => path))
  return new Map(changes)
}

function pinRecord(pin) {
  return isRecord(pin) && ['pinId', 'pageId', 'sectionId', 'elementId', 'note', 'createdAt'].every((key) => nonempty(pin[key])) &&
    CANDIDATE_IDS.includes(pin.candidateId) && isRevision(pin.baseRevision) && PIN_STATUSES.includes(pin.status) &&
    (pin.locked === undefined || typeof pin.locked === 'boolean') &&
    Number.isFinite(Date.parse(pin.createdAt)) && (pin.appliedRevision === undefined || isRevision(pin.appliedRevision))
}

function pinnedSection(ir, { candidateId, pageId, sectionId }) {
  const { pages, sections, globals, heroTopology } = resolveCandidate(ir, candidateId)
  const page = pages.find(({ id }) => id === pageId)
  if (page && (page.sectionIds.includes(sectionId) || sectionId === globals.headerSectionId || sectionId === globals.footerSectionId)) {
    const section = sections[sectionId]
    if (section && page.sectionIds.includes(sectionId) && isHeroRegion(section)) {
      const firstHero = page.sectionIds.find((id) => !sections[id].hidden && isHeroRegion(sections[id]))
      return { ...section, resolvedTopology: resolveHeroTopology(section, !page.legal && firstHero === sectionId ? heroTopology : undefined) }
    }
    return section
  }
}

function revisePins(current, ir, ackPinIds) {
  if (!Array.isArray(ackPinIds) || !ackPinIds.every(nonempty)) {
    throw errorWithCode('INVALID_INPUT', 'Provide pin IDs to acknowledge.')
  }
  const ids = new Set(ackPinIds)
  if ([...ids].some((id) => !current.pins.some(({ pinId }) => pinId === id))) {
    throw errorWithCode('UNKNOWN_PIN_ID', 'One or more pin IDs do not exist.')
  }
  const conflicts = current.pins.filter((pin) => pin.locked && pin.status === 'open' && !ids.has(pin.pinId) &&
    !isDeepStrictEqual(pinnedSection(current.ir, pin), pinnedSection(ir, pin)))
  if (conflicts.length) {
    throw errorWithCode('PIN_CONFLICT', 'Acknowledge the locks on the sections this revision changes.',
      { pinIds: conflicts.map(({ pinId }) => pinId) })
  }
  return current.pins.map((pin) => ids.has(pin.pinId) && pin.status !== 'acked'
    ? { ...pin, status: 'acked', appliedRevision: ir.revision } : pin)
}

function readPins(root, path = PINS_PATH) {
  const pins = readJSON(root, path) ?? []
  if (!Array.isArray(pins) || !pins.every(pinRecord) || new Set(pins.map(({ pinId }) => pinId)).size !== pins.length) {
    throw errorWithCode('PROJECT_STATE_INVALID', 'Invalid pin records.')
  }
  return pins
}

function readSnapshot(project, revision) {
  const root = project.projectRoot
  const path = snapshotPath(revision)
  const meta = readJSON(root, path + '/meta.json')
  if (!isRecord(meta) || meta.revision !== revision || !Array.isArray(meta.files)) {
    throw errorWithCode('SNAPSHOT_NOT_FOUND', 'Snapshot is missing or invalid.', { revision })
  }
  const ir = migrateIR(readJSON(root, path + '/ir.json'))
  const manifest = migrateManifest(readJSON(root, path + '/manifest.json'))
  const pins = readPins(root, path + '/pins.json')
  assertIR(ir)
  assertManifest(manifest, project.projectId)
  if (ir.projectId !== project.projectId || ir.revision !== revision || manifest.revision !== revision) {
    throw errorWithCode('PROJECT_STATE_INVALID', 'Snapshot revision or project ID mismatches.')
  }

  const files = new Map()
  const paths = []
  for (const entry of meta.files) {
    if (!isRecord(entry) || typeof entry.existed !== 'boolean') {
      throw errorWithCode('PROJECT_STATE_INVALID', 'Invalid snapshot file entry.')
    }
    const rel = projectFile(root, entry.path)
    paths.push(rel)
    const backup = path + '/files/' + rel
    const backupPath = resolveSafeWritePath(root, backup)
    const bytes = entry.existed ? readBytes(root, backupPath) : null
    if (entry.existed && (bytes === null || hash(bytes) !== entry.sha256)) {
      throw errorWithCode('PROJECT_STATE_INVALID', 'Snapshot file is missing or its hash mismatches.', { path: rel })
    }
    files.set(rel, bytes)
  }
  checkDistinct(paths)
  return { ir, manifest, pins, files }
}

function writeSnapshot(root, { ir, manifest, pins }, previousFiles, summary) {
  const path = snapshotPath(ir.revision)
  ensureSafeDirectory(root, path + '/files')
  const files = []
  for (const [rel, bytes] of previousFiles) {
    if (bytes !== null) atomicWriteFileSafe(root, path + '/files/' + rel, bytes)
    files.push({ path: rel, existed: bytes !== null, ...(bytes === null ? {} : { sha256: hash(bytes) }) })
  }
  writeJSON(root, path + '/ir.json', ir)
  writeJSON(root, path + '/manifest.json', manifest)
  writeJSON(root, path + '/pins.json', pins)
  writeJSON(root, path + '/meta.json', { revision: ir.revision, summary, files })
}

function checkOwnership(manifest, path, bytes, allowCustom) {
  const ownership = Object.hasOwn(manifest?.fileOwnership ?? {}, path) ? manifest.fileOwnership[path] : undefined
  if (!ownership && bytes !== null) {
    throw errorWithCode('FILE_OWNERSHIP_CONFLICT', 'An existing file is not managed by Sitebrew.', { path })
  }
  if (ownership && ((ownership.owner !== 'generated' && !(ownership.owner === 'custom' && allowCustom)) ||
      bytes === null || (!(ownership.owner === 'generated' && path === 'tsconfig.json') && hash(bytes) !== ownership.sha256))) {
    throw errorWithCode('FILE_OWNERSHIP_CONFLICT', 'A managed file has changed outside Sitebrew.', { path })
  }
}

function commitState(root, current, next, changes, summary, customPaths = new Set()) {
  const prior = new Map()
  const writes = new Map()
  for (const [path, nextBytes] of changes) {
    const bytes = readBytes(root, path)
    checkOwnership(current.manifest, path, bytes, customPaths.has(path))
    if (bytes === null ? nextBytes === null : nextBytes !== null && bytes.equals(nextBytes)) continue
    prior.set(path, bytes)
    writes.set(path, nextBytes)
  }
  if (current.ir) writeSnapshot(root, current, prior, summary)
  else writeSnapshot(root, next, new Map(), summary)

  writes.set(IR_PATH, Buffer.from(json(next.ir)))
  writes.set(MANIFEST_PATH, Buffer.from(json(next.manifest)))
  if (current.manifest?.launchAddon || next.manifest.launchAddon) {
    writes.set(LAUNCH_PATH, next.manifest.launchAddon ? Buffer.from(json(next.manifest.launchAddon)) : null)
  }
  const pins = json(next.pins)
  if (!current.ir || pins !== json(current.pins)) writes.set(PINS_PATH, Buffer.from(pins))
  for (const path of [IR_PATH, MANIFEST_PATH, PINS_PATH, LAUNCH_PATH]) {
    if (writes.has(path)) prior.set(path, readBytes(root, path))
  }
  const applied = []
  try {
    for (const [path, bytes] of writes) {
      writeBytes(root, path, bytes)
      applied.push(path)
    }
  } catch (error) {
    const errors = [error]
    for (const path of applied.reverse()) {
      try {
        writeBytes(root, path, prior.get(path))
      } catch (restoreError) {
        errors.push(restoreError)
      }
    }
    if (errors.length > 1) throw new AggregateError(errors, 'Could not restore the pre-change state.')
    throw error
  }
  return next
}

const REVISION_HELP = (current, expected) => `The project is at revision ${current}, not ${expected}. Re-read it, then retry with expectedRevision ${current}.`

export class ProjectRegistry {
  #byId = new Map()
  #byRoot = new Map()

  registerProject({ projectDir, mediaDir, requireServer = false, create = false }) {
    const projectRoot = localDirectory(projectDir, { create })
    const mediaRoot = mediaDir === undefined || mediaDir === null ? null : localDirectory(mediaDir)
    const existing = this.#byRoot.get(projectRoot)
    const manifest = migrateManifest(readJSON(projectRoot, MANIFEST_PATH))
    const projectId = manifest?.projectId ?? existing?.projectId ?? 'sb-' + hash(projectRoot).slice(0, 20)
    if (!nonempty(projectId)) throw errorWithCode('PROJECT_STATE_INVALID', 'Invalid project ID.')
    if (manifest !== null) assertManifest(manifest, projectId)
    if ((existing && existing.projectId !== projectId) ||
        (this.#byId.has(projectId) && this.#byId.get(projectId).projectRoot !== projectRoot)) {
      throw errorWithCode('PROJECT_ID_CONFLICT', 'The project ID already belongs to a different registration.')
    }
    ensureSafeDirectory(projectRoot, SNAPSHOTS)
    ensureSitebrewGitignore(projectRoot)
    const project = {
      projectId, projectRoot, mediaRoot: mediaDir === undefined ? existing?.mediaRoot ?? null : mediaRoot,
      outputMode: manifest?.outputMode ?? ((requireServer || existing?.outputMode === 'server') ? 'server' : 'static'),
    }
    this.#byId.set(projectId, project)
    this.#byRoot.set(projectRoot, project)
    return { projectId, projectRoot, mediaRoot: project.mediaRoot }
  }

  resolveProject(projectId) {
    const project = this.#byId.get(projectId)
    if (!project) throw errorWithCode('UNKNOWN_PROJECT_ID', 'Register the project using preflight first.')
    return { ...project }
  }

  projectByDirectory(projectDir) {
    let root
    try {
      root = localDirectory(projectDir)
    } catch {
      throw errorWithCode('UNKNOWN_PROJECT_ID', 'The directory has no registered project.')
    }
    const registered = this.#byRoot.get(root)
    if (registered) return { ...registered }
    if (!readJSON(root, MANIFEST_PATH)) throw errorWithCode('UNKNOWN_PROJECT_ID', 'The directory has no registered project.')
    return this.resolveProject(this.registerProject({ projectDir: root }).projectId)
  }

  #registeredRoot(root) {
    if (!nonempty(root)) throw errorWithCode('UNKNOWN_PROJECT_ID', 'A registered project root is required.')
    const project = this.#byRoot.get(root)
    if (!project || localDirectory(root) !== root) throw errorWithCode('UNKNOWN_PROJECT_ID', 'Unknown project root.')
    return project
  }

  #state(project) {
    const root = project.projectRoot
    const manifest = migrateManifest(readJSON(root, MANIFEST_PATH))
    const ir = migrateIR(readJSON(root, IR_PATH))
    if (manifest !== null || ir !== null) {
      assertManifest(manifest, project.projectId)
      assertIR(ir)
      if (manifest.revision !== ir.revision || ir.projectId !== project.projectId) {
        throw errorWithCode('PROJECT_STATE_INVALID', 'Manifest and Site IR revisions or project IDs differ.')
      }
    }
    return { manifest, ir, pins: readPins(root) }
  }

  #expected(project, expected) {
    const state = this.#state(project)
    const currentRevision = state.ir?.revision ?? 0
    if (currentRevision !== expected) {
      throw errorWithCode('REVISION_CONFLICT', REVISION_HELP(currentRevision, expected), { currentRevision })
    }
    return state
  }

  readProject(projectRoot, expectedRevision) {
    const project = this.#registeredRoot(projectRoot)
    return withLock(projectRoot, () => expectedRevision === undefined ? this.#state(project) : this.#expected(project, expectedRevision))
  }

  commitRevision({ projectRoot, expectedRevision, nextIR, filesToWrite = {}, summary, outputMode, ownerByPath = {}, compilation, ackPinIds = [] }) {
    const project = this.#registeredRoot(projectRoot)
    return withLock(projectRoot, () => {
      const current = this.#expected(project, expectedRevision)
      const ir = { ...nextIR, revision: expectedRevision + 1 }
      assertIR(ir)
      if (ir.projectId !== project.projectId) throw errorWithCode('UNKNOWN_PROJECT_ID', 'Site IR belongs to another project.')
      const pins = revisePins(current, ir, ackPinIds)
      const changes = changesFor(projectRoot, filesToWrite)
      const customPaths = new Set(Object.keys(ownerByPath))
      if ([...customPaths].some((path) => ownerByPath[path] !== 'custom' || !changes.has(path) || !path.startsWith('components/custom/'))) {
        throw errorWithCode('INVALID_INPUT', 'Custom ownership requires a promoted file in components/custom/.')
      }
      const fileOwnership = {
        ...current.manifest?.fileOwnership,
        ...Object.fromEntries([...changes].map(([path, bytes]) => {
          const old = Object.hasOwn(current.manifest?.fileOwnership ?? {}, path) ? current.manifest.fileOwnership[path] : undefined
          return [path, { owner: customPaths.has(path) ? 'custom' : old?.owner ?? 'generated', sha256: hash(bytes) }]
        })),
      }
      checkDistinct(Object.keys(fileOwnership))
      const manifest = manifestFor(project, ir, current.manifest, fileOwnership, outputMode)
      if (compilation) {
        for (const path of current.manifest?.compilation?.files ?? []) {
          if (Object.hasOwn(current.manifest.fileOwnership, path) && fileOwnership[path]?.owner === 'generated') {
            const target = projectFile(projectRoot, path)
            if (changes.has(target)) continue
            if (lstatIfPresent(resolveSafeWritePath(projectRoot, target))) changes.set(target, null)
            delete fileOwnership[target]
          }
        }
        checkDistinct(changes.keys())
        const { siteUrl } = compilation.handoff
        manifest.compilation = { revision: ir.revision,
          files: [...changes].filter(([, bytes]) => bytes !== null).map(([path]) => path).sort(), ...(siteUrl ? { siteUrl } : {}) }
        manifest.handoff.optbrew = compilation.handoff
        if (compilation.launchAddon) manifest.launchAddon = compilation.launchAddon
        else delete manifest.launchAddon
      }
      assertManifest(manifest, project.projectId)
      return commitState(projectRoot, current, { ir, manifest, pins }, changes, summary, customPaths)
    })
  }

  undoRevision({ projectRoot, targetRevision, expectedRevision }) {
    const project = this.#registeredRoot(projectRoot)
    return withLock(projectRoot, () => {
      const current = this.#expected(project, expectedRevision)
      const target = targetRevision ?? expectedRevision - 1
      if (!isRevision(target) || target >= expectedRevision) {
        throw errorWithCode('SNAPSHOT_NOT_FOUND', 'Choose an earlier revision.')
      }
      const changes = new Map()
      let restored
      for (let revision = expectedRevision - 1; revision >= target; revision--) {
        restored = readSnapshot(project, revision)
        for (const [path, bytes] of restored.files) changes.set(path, bytes)
      }
      checkDistinct(changes.keys())
      const ir = { ...restored.ir, revision: expectedRevision + 1, restoredFromRevision: target }
      assertIR(ir)
      const manifest = { ...restored.manifest, revision: ir.revision, restoredFromRevision: target,
        lastDeploy: current.manifest.lastDeploy, adapterId: current.manifest.adapterId,
        remoteProjectId: current.manifest.remoteProjectId, deployExports: current.manifest.deployExports,
        deployments: current.manifest.deployments }
      if (manifest.compilation?.revision === target) manifest.compilation.revision = ir.revision
      const customPaths = new Set(Object.keys(current.manifest.fileOwnership)
        .filter((path) => current.manifest.fileOwnership[path].owner === 'custom'))
      return commitState(projectRoot, current, { ir, manifest, pins: restored.pins }, changes, 'Restore revision ' + target, customPaths)
    })
  }

  listPins(projectRoot, status) {
    this.#registeredRoot(projectRoot)
    if (status !== undefined && !PIN_STATUSES.includes(status)) throw errorWithCode('INVALID_INPUT', 'Invalid pin status.')
    return readPins(projectRoot).filter((pin) => status === undefined || pin.status === status)
  }

  mutateDeployment(projectRoot, action) {
    const project = this.#registeredRoot(projectRoot)
    return withLock(projectRoot, () => {
      const state = this.#state(project)
      const rawApprovals = readJSON(projectRoot, APPROVALS_PATH) ?? []
      const approvals = Array.isArray(rawApprovals) ? rawApprovals
        : (isRecord(rawApprovals) && Array.isArray(rawApprovals.approvals) ? rawApprovals.approvals : null)
      if (!approvals) throw errorWithCode('PROJECT_STATE_INVALID', 'Invalid deployment approvals.')
      const save = ({ manifest, approvals: nextApprovals }) => {
        ensureSitebrewGitignore(projectRoot, { onlyIfDirExists: true })
        if (nextApprovals) {
          const out = !Array.isArray(rawApprovals) && isRecord(rawApprovals)
            ? { version: rawApprovals.version ?? 1, approvals: nextApprovals } : nextApprovals
          writeJSON(projectRoot, APPROVALS_PATH, out)
        }
        if (manifest) writeJSON(projectRoot, MANIFEST_PATH, manifest)
      }
      return action({ ...state, approvals, save })
    })
  }

  addPin(projectRoot, pin) {
    const project = this.#registeredRoot(projectRoot)
    return withLock(projectRoot, () => {
      const { ir, pins } = this.#state(project)
      const record = { pinId: randomUUID(), status: 'open', createdAt: new Date().toISOString(), ...pin }
      if (!pinRecord(record) || !ir || record.baseRevision > ir.revision || pins.some(({ pinId }) => pinId === record.pinId)) {
        throw errorWithCode('INVALID_INPUT', 'Invalid or duplicate pin.')
      }
      writeJSON(projectRoot, PINS_PATH, [...pins, record])
      return record
    })
  }

  ackPins(projectRoot, { pinIds, appliedRevision }) {
    const project = this.#registeredRoot(projectRoot)
    return withLock(projectRoot, () => {
      const { ir, pins } = this.#expected(project, appliedRevision)
      if (!ir || !Array.isArray(pinIds) || !pinIds.every(nonempty)) {
        throw errorWithCode('INVALID_INPUT', 'Provide pin IDs and the applied revision.')
      }
      const ids = new Set(pinIds)
      if ([...ids].some((id) => !pins.some((pin) => pin.pinId === id))) {
        throw errorWithCode('UNKNOWN_PIN_ID', 'One or more pin IDs do not exist.')
      }
      const updated = pins.map((pin) => {
        if (ids.has(pin.pinId) && pin.status !== 'acked') return { ...pin, status: 'acked', appliedRevision }
        if (pin.status === 'open' && !pin.locked && pin.baseRevision < appliedRevision) return { ...pin, status: 'stale' }
        return pin
      })
      writeJSON(projectRoot, PINS_PATH, updated)
      return updated
    })
  }
}

export const projectRegistry = new ProjectRegistry()
export const registerProject = projectRegistry.registerProject.bind(projectRegistry)
export const commitRevision = projectRegistry.commitRevision.bind(projectRegistry)
export const undoRevision = projectRegistry.undoRevision.bind(projectRegistry)
export const listPins = projectRegistry.listPins.bind(projectRegistry)
export const addPin = projectRegistry.addPin.bind(projectRegistry)
export const ackPins = projectRegistry.ackPins.bind(projectRegistry)
