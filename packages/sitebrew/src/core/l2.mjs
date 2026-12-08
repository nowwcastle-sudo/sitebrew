import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { readdirSync, rmSync } from 'node:fs'
import { createServer, get } from 'node:http'
import { CANDIDATE_IDS, isRecord, isRevision } from './ir.mjs'
import { parseL2Markup } from './l2-markup.mjs'
import { errorWithCode, projectRegistry } from './project.mjs'
import { atomicWriteFileSafe, ensureSafeDirectory, isSafeRelativePath, lstatIfPresent, readLocalInputFile,
  resolveSafeWritePath } from './safe-path.mjs'
import { containsPlaceholder } from './truth.mjs'
import { analyzeOwnershipConflicts } from '../compiler/ownership.mjs'
import { evaluateHardGates, htmlText } from '../qa/gates.mjs'
import { renderPreviewHtml } from '../studio/shell.mjs'

const host = '127.0.0.1'
const maxFileBytes = 256 * 1024
const l2Root = '.sitebrew/l2/'
const invalid = (message) => errorWithCode('INVALID_INPUT', message)
const unsafePath = () => errorWithCode('UNSAFE_PATH', 'Use project-relative JSX files under components/custom/.')
const unsafeCode = () => errorWithCode('L2_UNSAFE_CODE', 'The staged module uses unsafe or unsupported code.')
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i

function projectState({ projectRoot, projectId, expectedRevision, registry }) {
  if (!isRevision(expectedRevision)) throw invalid('Use a positive base revision.')
  const state = registry.readProject(projectRoot, expectedRevision)
  if (state.ir?.projectId !== projectId) throw errorWithCode('UNKNOWN_PROJECT_ID', 'Site IR belongs to another project.')
  return state
}

function targetPaths(root, files) {
  if (!Array.isArray(files) || !files.length || files.length > 20) throw invalid('Provide one to twenty custom JSX files.')
  const paths = files.map((file) => {
    if (!isSafeRelativePath(file)) throw unsafePath()
    const path = file.replaceAll('\\', '/')
    if (!/^components\/custom\/(?:[^/]+\/)*[^/]+\.[jt]sx$/.test(path)) throw unsafePath()
    resolveSafeWritePath(root, path)
    return path
  })
  if (new Set(paths.map((path) => path.normalize('NFC').toLowerCase())).size !== paths.length) throw unsafePath()
  return paths
}

function sectionPage(ir, id) {
  if (typeof id !== 'string' || !Object.hasOwn(ir.sections, id)) throw invalid('Choose an existing target section.')
  const page = ir.pages.find(({ sectionIds }) => sectionIds.includes(id)) ??
    ([ir.globals.headerSectionId, ir.globals.footerSectionId].includes(id) ? ir.pages[0] : undefined)
  if (!page) throw invalid('The target section must be used by a page.')
  return page
}

function verifyProjectTargets({ projectRoot, ir, manifest, paths, sectionId }) {
  const normalized = (path) => path.replaceAll('\\', '/').normalize('NFC').toLowerCase()
  const pathsUsedElsewhere = new Set(ir.customModules.filter((module) => module.sectionId !== sectionId)
    .flatMap((module) => (module.files ?? [module.path]).map(normalized)))
  if (paths.some((path) => pathsUsedElsewhere.has(normalized(path)))) {
    throw errorWithCode('FILE_OWNERSHIP_CONFLICT', 'The custom path belongs to another section.')
  }
  analyzeOwnershipConflicts({ projectRoot, manifest, files: paths, allowCustom: true })
}

export function prepareL2Revision({ projectRoot, projectId, expectedRevision, payload = {}, registry = projectRegistry }) {
  const { ir, manifest } = projectState({ projectRoot, projectId, expectedRevision, registry })
  if (!isRecord(payload)) throw invalid('Provide an L2 payload.')
  const { targetSectionId } = payload
  const page = sectionPage(ir, targetSectionId)
  const slug = targetSectionId.toLowerCase().replace(/[^a-z\d]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'section'
  const prior = ir.customModules.find(({ sectionId }) => sectionId === targetSectionId)
  const allowedPaths = targetPaths(projectRoot, payload.files ?? [prior?.path ?? 'components/custom/' + slug + '.tsx'])
  verifyProjectTargets({ projectRoot, ir, manifest, paths: allowedPaths, sectionId: targetSectionId })
  const l2SessionId = randomUUID()
  const directory = l2Root + l2SessionId
  const workspaceRelDir = directory + '/workspace'
  ensureSafeDirectory(projectRoot, workspaceRelDir)
  try {
    const meta = { l2SessionId, projectId, baseRevision: expectedRevision, targetSectionId, allowedPaths,
      createdAt: new Date().toISOString() }
    atomicWriteFileSafe(projectRoot, directory + '/meta.json', JSON.stringify(meta, null, 2), 'utf8')
    const { componentId, kind } = ir.sections[targetSectionId]
    const snapshot = { schemaVersion: ir.schemaVersion, revision: ir.revision, locale: ir.locale,
      page: { id: page.id, route: page.route }, section: { id: targetSectionId, componentId, kind } }
    atomicWriteFileSafe(projectRoot, directory + '/snapshot.json', JSON.stringify(snapshot, null, 2), 'utf8')
    for (const path of allowedPaths) {
      if (lstatIfPresent(resolveSafeWritePath(projectRoot, path))) {
        atomicWriteFileSafe(projectRoot, workspaceRelDir + '/' + path,
          readLocalInputFile(path, { root: projectRoot, maxBytes: maxFileBytes }))
      }
    }
  } catch (error) {
    rmSync(resolveSafeWritePath(projectRoot, directory), { recursive: true, force: true })
    throw error
  }
  return { l2SessionId, workspaceRelDir, baseRevision: expectedRevision, allowedPaths }
}

function workspaceFiles(root, directory, prefix = '') {
  const result = []
  for (const entry of readdirSync(resolveSafeWritePath(root, directory), { withFileTypes: true })) {
    const path = prefix + entry.name
    const checked = resolveSafeWritePath(root, directory + '/' + entry.name)
    if (entry.isDirectory()) result.push(...workspaceFiles(root, checked, path + '/'))
    else if (entry.isFile()) result.push(path)
    else throw unsafePath()
  }
  return result
}

function stagedContent(root, workspace, allowedPaths, stagedFiles) {
  const allowed = new Set(allowedPaths)
  const ensureAllowed = (path) => {
    const [normalized] = targetPaths(root, [path])
    if (!allowed.has(normalized)) throw unsafePath()
    return normalized
  }
  workspaceFiles(root, workspace).forEach(ensureAllowed)
  if (stagedFiles !== undefined) {
    if (!isRecord(stagedFiles) && !Array.isArray(stagedFiles)) throw invalid('Provide staged files as path and text pairs.')
    const entries = Array.isArray(stagedFiles) ? stagedFiles.map((entry) => [entry?.path, entry?.content]) : Object.entries(stagedFiles)
    const seen = new Set()
    const validated = entries.map(([file, text]) => {
      const path = ensureAllowed(file)
      if (seen.has(path) || typeof text !== 'string' || Buffer.byteLength(text) > maxFileBytes) throw invalid('Invalid staged file.')
      seen.add(path)
      return [path, text]
    })
    for (const [path, text] of validated) atomicWriteFileSafe(root, workspace + '/' + path, text, 'utf8')
  }
  const existing = workspaceFiles(root, workspace)
  existing.forEach(ensureAllowed)
  if (!existing.includes(allowedPaths[0])) throw invalid('Stage the primary module before verification.')
  return Object.fromEntries(allowedPaths.filter((path) => existing.includes(path)).map((path) => {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(readLocalInputFile(workspace + '/' + path,
      { root, maxBytes: maxFileBytes }))
    return [path, text]
  }))
}

const forbidden = /\b(?:node:)?child_process\b|\bprocess\s*\.\s*env\b|\bfs\s*\.|\beval\s*\(|\bnew\s+Function\b|<form\b[^>]*\baction\s*=\s*['"]?mailto:/i

function fetchPreview(url) {
  return new Promise((resolve, reject) => {
    const req = get(url, { agent: false, signal: AbortSignal.timeout(4000) }, (res) => {
      res.setEncoding('utf8')
      let html = ''
      res.on('data', (chunk) => { html += chunk })
      res.on('error', reject)
      res.on('end', () => res.statusCode === 200 ? resolve(html) : reject(unsafeCode()))
    })
    req.on('error', reject)
  })
}

async function verifyPreview(ir, entryId) {
  const docs = new Map()
  const ids = ir.candidates ? CANDIDATE_IDS : [ir.selectedCandidate ?? 'a']
  let authority
  const server = createServer((req, res) => {
    const html = docs.get(req.url)
    if (req.headers.host !== authority || req.headers.cookie || req.headers.authorization ||
        req.headers['x-sitebrew-nonce'] || req.method !== 'GET' || html === undefined) {
      res.writeHead(403).end()
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff' }).end(html)
  })
  try {
    server.listen(0, host)
    await once(server, 'listening')
    authority = host + ':' + server.address().port
    const verificationOrigin = 'http://' + authority
    const renderedByCandidate = {}
    let found = false
    for (const id of ids) {
      renderedByCandidate[id] = []
      for (const [index, { route }] of ir.pages.entries()) {
        const verificationPath = '/verify/' + id + '/' + index
        docs.set(verificationPath, renderPreviewHtml(ir, { candidateId: id, route }))
        const html = await fetchPreview(verificationOrigin + verificationPath)
        found ||= html.includes('data-sb-l2-module="' + entryId + '"')
        renderedByCandidate[id].push({ route, html })
      }
    }
    if (!found) throw unsafeCode()
    const gates = evaluateHardGates({ ir, renderedByCandidate, env: {}, requireBrowser: false })
    if (Object.values(gates.truthGate.byCandidate).some((gate) =>
      gate.blockers.some(({ code }) => code === 'TRUTH_PLACEHOLDER_TEXT'))) {
      throw errorWithCode('TRUTH_PLACEHOLDER_TEXT', 'Remove placeholder text before promotion.')
    }
    if (Object.values(gates).some((gate) => gate.status === 'fail')) {
      throw errorWithCode('L2_VERIFICATION_FAILED', 'The isolated preview did not pass the hard gates.', { hardGates: gates })
    }
    return verificationOrigin
  } finally {
    await new Promise((resolve) => {
      server.close(resolve)
      server.closeAllConnections()
    })
  }
}

export async function verifyL2Revision({ projectRoot, projectId, expectedRevision, payload = {}, registry = projectRegistry }) {
  const { ir, manifest } = projectState({ projectRoot, projectId, expectedRevision, registry })
  const id = payload?.l2SessionId
  if (typeof id !== 'string' || !uuid.test(id)) throw invalid('Provide a valid L2 session ID.')
  const directory = l2Root + id
  const metaPath = directory + '/meta.json'
  if (!lstatIfPresent(resolveSafeWritePath(projectRoot, metaPath))) throw errorWithCode('L2_SESSION_NOT_FOUND', 'The L2 session is missing.')
  let meta
  try {
    meta = JSON.parse(readLocalInputFile(metaPath, { root: projectRoot, maxBytes: maxFileBytes }).toString('utf8'))
  } catch (error) {
    if (error instanceof SyntaxError) throw invalid('The L2 session metadata is invalid.')
    throw error
  }
  if (!isRecord(meta) || meta.projectId !== projectId || meta.l2SessionId !== id) throw invalid('The L2 session does not match the project.')
  if (meta.baseRevision !== expectedRevision) throw errorWithCode('REVISION_CONFLICT', 'The L2 session is based on an earlier revision.')
  const sectionId = meta.targetSectionId
  const { id: pageId } = sectionPage(ir, sectionId)
  const allowedPaths = targetPaths(projectRoot, meta.allowedPaths)
  verifyProjectTargets({ projectRoot, ir, manifest, paths: allowedPaths, sectionId })
  const filesToWrite = stagedContent(projectRoot, directory + '/workspace', allowedPaths, payload.stagedFiles)
  const trees = Object.entries(filesToWrite).map(([path, code]) => {
    if (containsPlaceholder(code)) throw errorWithCode('TRUTH_PLACEHOLDER_TEXT', 'Remove placeholder text before promotion.')
    if (forbidden.test(code)) throw unsafeCode()
    return [path, parseL2Markup(code)]
  })
  const [path, tree] = trees[0]
  const componentId = 'l2-' + id
  const nextIR = structuredClone(ir)
  delete nextIR.restoredFromRevision
  nextIR.sections[sectionId] = { ...nextIR.sections[sectionId], kind: 'l2-custom', componentId }
  for (const delta of Object.values(nextIR.candidates ?? {})) {
    const override = delta.sectionOverrides?.[sectionId]
    if (override) {
      delete override.kind
      delete override.componentId
    }
  }
  const promotedFiles = Object.keys(filesToWrite)
  nextIR.customModules = [...nextIR.customModules.filter((module) => module.sectionId !== sectionId),
    { id: componentId, pageId, sectionId, path, files: promotedFiles, tree }]
  const verificationOrigin = await verifyPreview(nextIR, componentId)
  const ownerByPath = Object.fromEntries(promotedFiles.map((file) => [file, 'custom']))
  const state = registry.commitRevision({ projectRoot, expectedRevision, nextIR, filesToWrite, ownerByPath, summary: 'Promote L2 revision' })
  rmSync(resolveSafeWritePath(projectRoot, directory), { recursive: true, force: true, maxRetries: 3 })
  return { ok: true, revision: state.ir.revision, promotedFiles, verificationOrigin, undoAvailable: true }
}
