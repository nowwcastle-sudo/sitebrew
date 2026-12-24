import { randomBytes, timingSafeEqual } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { CANDIDATE_IDS, isRecord, isRevision, mergeBrand, nonempty, resolveCandidate, validateSiteIR } from '../core/ir.mjs'
import { mediaType, readMediaAsset } from '../core/media.mjs'
import { errorWithCode, projectRegistry } from '../core/project.mjs'
import { resolveDesignTokens } from '../core/tokens.mjs'
import { runTruthGate } from '../core/truth.mjs'
import { buildRenderDocument } from '../compiler/render-model.mjs'
import { buildRenderTree } from '../compiler/render-tree.mjs'
import { HERO_TOPOLOGIES, isHeroRegion, normalizeCtaHref, SECTION_TOPOLOGIES } from '../compiler/topologies/index.mjs'
import { confirmDeployInStudio, listDeployApprovals } from '../deploy/gate.mjs'
import { reviewDesign } from '../core/l1.mjs'
import { themeContrast } from '../qa/gates.mjs'
import { describeCandidateDesign, renderControlHtml } from './control.mjs'
import { renderPreviewHtml } from './shell.mjs'

const HOST = '127.0.0.1'
const MAX_BODY = 1024 * 1024
const secret = () => randomBytes(32).toString('hex')
const equalToken = (given, expected) => typeof given === 'string' && /^[a-f0-9]{64}$/.test(given) &&
  timingSafeEqual(Buffer.from(given, 'hex'), Buffer.from(expected, 'hex'))
const invalid = (message) => errorWithCode('INVALID_INPUT', message)
const copyFields = ['headline', 'subheadline', 'ctaLabel']
const sectionFields = [...copyFields, 'title', 'body', 'ctaHref', 'secondaryCtaLabel', 'secondaryCtaHref']
const colorKeys = ['primary', 'secondary', 'accent', 'ink', 'surface', 'background', 'foreground', 'card',
  'popover', 'muted', 'border', 'input', 'ring', ...['primary', 'secondary', 'accent', 'card', 'popover', 'muted']
    .map((key) => key + '-foreground')]
const hasFields = (value, allowed) => isRecord(value) && Object.keys(value).every((key) => allowed.includes(key))

function respond(res, status, data, headers = {}) {
  res.writeHead(status, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer', 'Content-Type': 'application/json; charset=utf-8', ...headers })
  res.end(Buffer.isBuffer(data) || typeof data === 'string' ? data : JSON.stringify(data))
}

function deny(res, status, code, message, data, headers) {
  respond(res, status, { ok: false, code, message, ...(data === undefined ? {} : { data }) }, headers)
}

const notFound = (res) => deny(res, 404, 'NOT_FOUND', 'Nothing is served at this URL.')
const hostMatch = (req, res, host) => {
  if (req.headers.host === host) return true
  deny(res, 403, 'FORBIDDEN_HOST', 'Use the local Studio address.')
  return false
}

function parseTarget(target) {
  if (!target?.startsWith('/') || target.startsWith('//')) throw invalid('Invalid request path.')
  const end = target.indexOf('?')
  const path = end < 0 ? target : target.slice(0, end)
  try {
    return { path: decodeURIComponent(path), query: new URLSearchParams(end < 0 ? '' : target.slice(end + 1)) }
  } catch {
    throw invalid('Invalid path encoding.')
  }
}

async function readBody(req) {
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size <= MAX_BODY) chunks.push(chunk)
  }
  // Drain the request before replying so a client still uploading gets the 413 instead of a TCP reset.
  if (size > MAX_BODY) throw errorWithCode('BODY_TOO_LARGE', 'Request body exceeds 1 MB.')
  try {
    const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
    if (isRecord(body)) return body
  } catch {
    // Parsing and type failures share the same client response.
  }
  throw invalid('Provide a UTF-8 JSON object.')
}

export function dialPatch(ir, patch) {
  if (!hasFields(patch, ['candidateId', 'recipeId', 'axes', 'brand', 'sectionOverrides', 'copyDelta', 'assets'])) {
    throw invalid('Invalid Design Dial fields.')
  }
  const { recipeId, axes, brand, sectionOverrides, copyDelta, assets } = patch
  const candidateId = patch.candidateId ?? ir.selectedCandidate ?? 'a'
  if (!CANDIDATE_IDS.includes(candidateId)) throw invalid('Choose a candidate: a, b or c.')
  if (axes !== undefined && !isRecord(axes)) throw invalid('Use an object for design axes.')
  if (brand !== undefined && (!hasFields(brand, ['colors', 'fonts', 'radius', 'density', 'mode']) ||
      (brand.colors !== undefined && !hasFields(brand.colors, [...colorKeys, 'light', 'dark'])) ||
      (brand.fonts !== undefined && !hasFields(brand.fonts, ['display', 'displayKo', 'body', 'mono'])) ||
      ['light', 'dark'].some((mode) => brand.colors?.[mode] !== undefined && !hasFields(brand.colors[mode], colorKeys)))) {
    throw invalid('Invalid brand patch.')
  }
  const validCopy = (copy, fields) => hasFields(copy, fields) && Object.entries(copy).every(([key, value]) =>
    typeof value === 'string' && (!['headline', 'title'].includes(key) || nonempty(value)) &&
    (!key.endsWith('Href') || normalizeCtaHref(value) !== null))
  if (copyDelta !== undefined && !validCopy(copyDelta, copyFields)) throw invalid('Invalid copy delta.')
  if (sectionOverrides !== undefined && !isRecord(sectionOverrides)) throw invalid('Invalid section overrides.')
  if (assets !== undefined && (!isRecord(assets) || Object.entries(assets).some(([id, value]) =>
    !Object.hasOwn(ir.assets, id) || value !== null))) throw invalid('Set an existing asset ID to null to remove it from this candidate.')

  const candidates = ir.candidates ?? Object.fromEntries(CANDIDATE_IDS.map((id) =>
    [id, { recipeId: 'r1-measure', axes: {}, copyDelta: {} }]))
  const candidate = candidates[candidateId]
  const view = resolveCandidate(ir, candidateId)
  const overrides = Object.assign(Object.create(null), candidate.sectionOverrides)
  for (const [id, section] of Object.entries(sectionOverrides ?? {})) {
    if (!Object.hasOwn(ir.sections, id) || !hasFields(section, ['props', 'topologyId', 'hidden', 'assetIds']) ||
        (section.props !== undefined && !validCopy(section.props, sectionFields)) ||
        (section.topologyId !== undefined && !Object.hasOwn(isHeroRegion(view.sections[id]) ? HERO_TOPOLOGIES : SECTION_TOPOLOGIES,
          section.topologyId))) throw invalid('Invalid section edit.')
    const props = Object.fromEntries(Object.entries(section.props ?? {}).map(([key, value]) =>
      [key, key.endsWith('Href') ? normalizeCtaHref(value) : value]))
    overrides[id] = { ...overrides[id], ...section, props: { ...overrides[id]?.props, ...props } }
  }
  if (assets && Object.keys(assets).length) {
    for (const id of Object.keys(ir.sections)) {
      const assetIds = overrides[id]?.assetIds ?? view.sections[id].assetIds
      if (Array.isArray(assetIds) && assetIds.some((key) => Object.hasOwn(assets, key))) {
        overrides[id] = { ...overrides[id], assetIds: assetIds.filter((key) => !Object.hasOwn(assets, key)) }
      }
    }
  }
  const next = { ...ir, candidates: { ...candidates, [candidateId]: {
    ...candidate, ...(recipeId === undefined ? {} : { recipeId }), axes: { ...candidate.axes, ...axes },
    copyDelta: { ...candidate.copyDelta, ...copyDelta }, sectionOverrides: overrides,
    ...(brand ? { brandOverrides: mergeBrand(candidate.brandOverrides ?? {}, brand) } : {}),
  } } }
  const { valid, errors } = validateSiteIR(next)
  if (!valid) throw errorWithCode('INVALID_INPUT', 'Invalid Design Dial values.', { errors })
  for (const id of CANDIDATE_IDS) {
    const tokens = resolveDesignTokens(resolveCandidate(next, id))
    if (!themeContrast(tokens).every(({ ratio, minimum }) => ratio >= minimum)) {
      throw invalid('Palette text must meet AA contrast in both themes.')
    }
  }
  return next
}

function validatePin(ir, { candidateId, pageId, sectionId, elementId, note, baseRevision, locked }) {
  if (!CANDIDATE_IDS.includes(candidateId) || ![pageId, sectionId, elementId, note].every(nonempty) ||
      !isRevision(baseRevision) || note.length > 4000 || (locked !== undefined && typeof locked !== 'boolean')) {
    throw invalid('Invalid pin fields.')
  }
  if (baseRevision !== ir.revision) {
    throw errorWithCode('REVISION_CONFLICT', 'The preview changed. Select a pin again.', { currentRevision: ir.revision })
  }
  const route = ir.pages.find((page) => page.id === pageId)?.route
  const tree = route === undefined ? [] : buildRenderTree(buildRenderDocument(resolveCandidate(ir, candidateId), route,
    { includeEmptyMedia: true }))
  const match = (node) => typeof node !== 'string' && ((
    node.attributes['data-sb-section'] === sectionId && node.attributes['data-sb-element'] === elementId
  ) || node.children.some(match))
  if (!tree.some(match)) throw invalid('The pin target is not in this preview.')
  return { candidateId, pageId, sectionId, elementId, note: note.trim(), baseRevision, ...(locked === undefined ? {} : { locked }) }
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, HOST, () => {
      server.off('error', reject)
      resolve(server.address().port)
    })
  })
}

function stop(server) {
  if (!server.listening) return Promise.resolve()
  return new Promise((resolve) => {
    server.close(resolve)
    server.closeAllConnections()
  })
}

export async function startStudioServer({ projectId, projectRoot, mode = 'compare', registry = projectRegistry,
  l2PreviewOrigin: initialL2Origin }) {
  if (!['compare', 'revise'].includes(mode)) throw invalid('Choose compare or revise mode.')
  const project = projectId === undefined ? registry.projectByDirectory(projectRoot) : registry.resolveProject(projectId)
  projectId = project.projectId
  projectRoot = project.projectRoot
  const sessionToken = secret()
  const csrfNonce = secret()
  const pinNonce = secret()
  const clients = new Set()
  let previewIR = registry.readProject(projectRoot).ir
  if (!previewIR) throw invalid('Compose candidates before opening Studio.')

  let controlPort, previewPort, controlOrigin, previewOrigin, sessionCookieName, closing, closed = false
  let l2PreviewOrigin, l2CandidateId, revisionWatcher, diskStamp
  const emit = (event, data) => {
    const chunk = 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n'
    for (const client of clients) {
      if (!client.write(chunk)) client.destroy()
    }
  }
  const refresh = (event, data, ir) => {
    if (closed) return
    if (event === 'revision') previewIR = ir ?? registry.readProject(projectRoot).ir
    emit(event, data)
  }
  const setL2PreviewOrigin = (origin) => {
    const match = typeof origin === 'string' && /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})$/.exec(origin)
    if (closed || (origin != null && (!match || Number(match[1]) > 65535 ||
        origin === controlOrigin || origin === previewOrigin))) throw invalid('Choose a separate loopback L2 preview origin.')
    l2PreviewOrigin = origin ?? undefined
    l2CandidateId = l2PreviewOrigin ? previewIR.selectedCandidate ?? 'a' : undefined
    refresh('l2-preview', {})
  }
  const onRevision = (state) => {
    const { revision } = state.ir
    refresh('revision', { revision, ...(state.ir.restoredFromRevision === undefined ? {} :
      { restoredFromRevision: state.ir.restoredFromRevision }) }, state.ir)
    return { ok: true, revision, ir: state.ir, manifest: state.manifest }
  }

  const control = createServer(async (req, res) => {
    if (!hostMatch(req, res, HOST + ':' + controlPort)) return
    try {
      const { path, query } = parseTarget(req.url)
      const cookiePrefix = sessionCookieName + '='
      const cookie = req.headers.cookie?.split(';').map((part) => part.trim())
        .find((part) => part.startsWith(cookiePrefix))?.slice(cookiePrefix.length)
      const validCookie = equalToken(cookie, sessionToken)
      if (req.method === 'GET' && path === '/') {
        if (!validCookie && !equalToken(query.get('token'), sessionToken)) {
          return deny(res, 401, 'UNAUTHORIZED', 'Open the Studio launch URL.')
        }
        const candidateId = previewIR.selectedCandidate ?? 'a'
        const route = previewIR.pages.find((page) => page.route === '/')?.route ?? previewIR.pages[0].route
        const framePath = '/preview/' + candidateId + route.split('/').map(encodeURIComponent).join('/')
        const frameOrigin = candidateId === l2CandidateId ? l2PreviewOrigin : previewOrigin
        const initial = { candidateId, route, revision: previewIR.revision, frameOrigin }
        const designs = Object.fromEntries(CANDIDATE_IDS.map((id) => [id, describeCandidateDesign(resolveCandidate(previewIR, id))]))
        return respond(res, 200, renderControlHtml({ previewOrigin, l2PreviewOrigin, csrfNonce, pinNonce, initial, designs,
          mode, locale: previewIR.locale, advanced: query.get('advanced') === '1',
          frameUrl: frameOrigin + framePath + '?revision=' + initial.revision }), {
          'Content-Type': 'text/html; charset=utf-8',
          'Set-Cookie': cookiePrefix + sessionToken + '; HttpOnly; SameSite=Strict; Path=/',
          'Content-Security-Policy': "default-src 'none'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net; " +
            "font-src 'self' data: https://fonts.gstatic.com https://cdn.jsdelivr.net; script-src 'nonce-" + csrfNonce +
            "'; frame-src " + [previewOrigin, l2PreviewOrigin].filter(Boolean).join(' ') +
            "; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
        })
      }
      if (!path.startsWith('/api/')) return notFound(res)
      const bearer = /^Bearer ([a-f0-9]{64})$/i.exec(req.headers.authorization ?? '')?.[1]
      const fetchSite = req.headers['sec-fetch-site']
      const apiCookie = validCookie && (fetchSite === undefined || fetchSite === 'same-origin')
      if (!apiCookie && !equalToken(req.headers['x-sitebrew-token'], sessionToken) && !equalToken(bearer, sessionToken)) {
        return deny(res, 401, 'UNAUTHORIZED', 'Studio session is required.')
      }
      const method = req.method
      const mutates = ['POST', 'PATCH', 'DELETE'].includes(method)
      if (mutates && (req.headers.origin !== controlOrigin || !equalToken(req.headers['x-sitebrew-nonce'], csrfNonce))) {
        return deny(res, 403, 'FORBIDDEN_ORIGIN_OR_NONCE', 'Studio origin and nonce are required.')
      }
      if (method === 'GET' && path === '/api/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' })
        clients.add(res)
        res.once('close', () => clients.delete(res))
        req.once('close', () => { if (req.aborted) clients.delete(res) })
        res.write('event: connected\ndata: ' + JSON.stringify({ revision: previewIR.revision }) + '\n\n')
        return
      }
      if (method === 'GET' && path === '/api/pins') {
        return respond(res, 200, { ok: true, pins: registry.listPins(projectRoot) })
      }
      if (method === 'GET' && path === '/api/deploy/approvals') {
        return respond(res, 200, { ok: true, approvals: listDeployApprovals(projectRoot, registry) })
      }
      if (method === 'GET' && ['/api/ir', '/api/state'].includes(path)) {
        const { ir, manifest } = registry.readProject(projectRoot)
        if (ir.revision !== previewIR.revision) onRevision({ ir, manifest })
        const candidates = Object.fromEntries(CANDIDATE_IDS.map((id) => [id, resolveCandidate(ir, id)]))
        const designs = Object.fromEntries(Object.entries(candidates).map(([id, view]) => [id, describeCandidateDesign(view, ir.sections)]))
        return respond(res, 200, { ok: true, projectId, revision: ir.revision, ir, manifest, candidates, designs,
          previewOrigin, l2PreviewOrigin: l2PreviewOrigin ?? null, l2CandidateId, truthGate: runTruthGate(ir) })
      }
      const action = {
        'PATCH /api/ir/dial': 'dial', 'POST /api/pick': 'pick', 'POST /api/undo': 'undo',
        'POST /api/pins': 'pin', 'POST /api/design/review': 'review', 'POST /api/deploy/approve': 'approve',
      }[method + ' ' + path]
      if (!action) return notFound(res)
      const body = await readBody(req)
      const { expectedRevision, targetRevision, candidateId, patch } = body
      if (action === 'pin') {
        const { ir } = registry.readProject(projectRoot)
        const pin = registry.addPin(projectRoot, validatePin(ir, body))
        refresh('pin', { pin })
        return respond(res, 201, { ok: true, pin })
      }
      if (!isRevision(expectedRevision)) throw invalid('Provide expectedRevision.')
      if (action === 'undo') {
        if (targetRevision !== undefined && !isRevision(targetRevision)) throw invalid('Invalid targetRevision.')
        return respond(res, 200, onRevision(registry.undoRevision({ projectRoot, expectedRevision, targetRevision })))
      }
      if (action === 'approve') {
        if (!hasFields(body, ['expectedRevision', 'approvalId', 'target', 'visibility', 'artifactHash'])) {
          throw invalid('Provide the displayed deployment approval.')
        }
        const approval = confirmDeployInStudio({ ...body, projectId, projectRoot, registry })
        refresh('approval', {})
        return respond(res, 200, { ok: true, approval })
      }
      const { ir } = registry.readProject(projectRoot, expectedRevision)
      if (action === 'pick' && (!CANDIDATE_IDS.includes(candidateId) || !Object.hasOwn(ir.candidates ?? {}, candidateId))) {
        throw invalid('Choose a candidate: a, b or c.')
      }
      if (action === 'review' && (!CANDIDATE_IDS.includes(candidateId) || !isRecord(body.review))) throw invalid('Choose a candidate and a review decision.')
      const nextIR = action === 'pick' ? { ...ir, selectedCandidate: candidateId }
        : action === 'review' ? reviewDesign(ir, candidateId, body.review, 'studio') : dialPatch(ir, patch)
      delete nextIR.restoredFromRevision
      const state = registry.commitRevision({ projectRoot, expectedRevision, nextIR,
        summary: action === 'pick' ? 'Pick candidate ' + candidateId : action === 'review' ? 'Owner settles added text' : 'Apply Design Dial patch' })
      respond(res, 200, onRevision(state))
    } catch (error) {
      if (res.destroyed || res.headersSent) return
      const status = { INVALID_INPUT: 400, REVISION_CONFLICT: 409, PIN_CONFLICT: 409, PROJECT_BUSY: 409, SNAPSHOT_NOT_FOUND: 404,
        APPROVAL_NOT_FOUND: 404, APPROVAL_ALREADY_USED: 409, APPROVAL_HASH_MISMATCH: 409, APPROVAL_CONFIRMATION_MISMATCH: 409,
        BODY_TOO_LARGE: 413 }[error.code] ?? 500
      deny(res, status, status === 500 ? 'OPERATION_FAILED' : error.code,
        status === 500 ? 'The Studio operation failed.' : error.message, status === 500 ? undefined : error.details)
    }
  })

  const preview = createServer((req, res) => {
    if (!hostMatch(req, res, HOST + ':' + previewPort)) return
    try {
      const { path, query } = parseTarget(req.url)
      if (req.method !== 'GET') return notFound(res)
      const routeMatch = /^\/preview\/([abc])(\/.*)?$/.exec(path)
      if (routeMatch) {
        const [, candidateId, route = '/'] = routeMatch
        return respond(res, 200, renderPreviewHtml(previewIR, { candidateId, route, previewOrigin, controlOrigin,
          pinNonce, enablePinScript: true, markProposals: query.get('clean') !== '1' }), {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': 'frame-ancestors ' + controlOrigin + "; default-src 'self' 'unsafe-inline' data:; " +
            "script-src 'nonce-" + pinNonce + "'; object-src 'none'; frame-src 'none'; base-uri 'none'; " +
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net; " +
            "font-src 'self' data: https://fonts.gstatic.com https://cdn.jsdelivr.net; " +
            "form-action 'none'; connect-src 'none'",
        })
      }
      if (/^\/textures\/glass-grain-(light|dark)\.webp$/.test(path)) {
        return respond(res, 200, readFileSync(new URL('../../assets' + path, import.meta.url)), {
          'Content-Type': 'image/webp',
        })
      }
      if (path.startsWith('/media/')) {
        const relative = path.slice('/media/'.length)
        const type = mediaType(relative)
        if (!type) return notFound(res)
        const pathKey = relative.replaceAll('\\', '/')
        const asset = Object.values(previewIR.assets).find((item) =>
          item.source !== 'empty' && item.path.replaceAll('\\', '/') === pathKey)
        if (!asset) return notFound(res)
        return respond(res, 200, readMediaAsset(asset, projectRoot, project.mediaRoot), {
          'Content-Type': type, 'Content-Security-Policy': "sandbox; default-src 'none'; frame-ancestors 'none'",
        })
      }
      notFound(res)
    } catch (error) {
      if (['INVALID_ROUTE', 'UNSAFE_PATH', 'ENOENT', 'ENOTDIR'].includes(error.code)) return notFound(res)
      if (error.code === 'INVALID_INPUT') return deny(res, 400, error.code, error.message)
      deny(res, 500, 'OPERATION_FAILED', 'Could not render this preview.')
    }
  })

  const close = () => {
    if (closing) return closing
    closed = true
    clearInterval(revisionWatcher)
    l2PreviewOrigin = l2CandidateId = undefined
    const stops = [stop(control), stop(preview)]
    for (const client of clients) client.destroy()
    clients.clear()
    closing = Promise.all(stops).then(() => undefined)
    return closing
  }
  try {
    // Start sequentially so a bind failure cannot leave another listener pending.
    previewPort = await listen(preview)
    previewOrigin = 'http://' + HOST + ':' + previewPort
    controlPort = await listen(control)
    sessionCookieName = 'sb_session_' + controlPort
    controlOrigin = 'http://' + HOST + ':' + controlPort
    if (initialL2Origin !== undefined) setL2PreviewOrigin(initialL2Origin)
    const irPath = join(projectRoot, '.sitebrew', 'site.ir.json')
    revisionWatcher = setInterval(() => {
      try {
        const { mtimeNs, ino, size } = statSync(irPath, { bigint: true })
        const stamp = [mtimeNs, ino, size].join(':')
        if (stamp === diskStamp) return
        const state = registry.readProject(projectRoot)
        diskStamp = stamp
        if (state.ir.revision !== previewIR.revision) onRevision(state)
      } catch {
        // A competing writer or atomic rename can make the state temporarily unreadable.
      }
    }, 400).unref()
    return { projectId, mode, controlOrigin, controlUrl: controlOrigin, previewOrigin,
      get l2PreviewOrigin() { return l2PreviewOrigin }, setL2PreviewOrigin,
      launchUrl: controlOrigin + '/?token=' + sessionToken, ports: { control: controlPort, preview: previewPort },
      get revision() { return previewIR.revision },
      sessionToken, csrfNonce, pinNonce, refresh, close, get closed() { return closed } }
  } catch (error) {
    await close()
    throw error
  }
}

export class StudioManager {
  #sessions = new Map()
  #closing

  async open({ projectId, ...options }) {
    if (this.#closing) await this.#closing
    const existing = this.#sessions.get(projectId)
    if (existing && !existing.studio?.closed) return existing.pending
    const entry = {}
    entry.pending = startStudioServer({ projectId, ...options }).then((studio) => {
      entry.studio = studio
      return studio
    }).catch((error) => {
      if (this.#sessions.get(projectId) === entry) this.#sessions.delete(projectId)
      throw error
    })
    this.#sessions.set(projectId, entry)
    return entry.pending
  }

  get(projectId) {
    const studio = this.#sessions.get(projectId)?.studio
    return studio?.closed ? undefined : studio
  }

  async close(projectId) {
    const entry = this.#sessions.get(projectId)
    if (!entry) return
    try {
      const studio = await entry.pending.catch(() => undefined)
      await studio?.close()
    } finally {
      if (this.#sessions.get(projectId) === entry) this.#sessions.delete(projectId)
    }
  }

  async closeAll() {
    this.#closing ??= Promise.all([...this.#sessions.keys()].map((id) => this.close(id)))
      .finally(() => { this.#closing = undefined })
    await this.#closing
  }
}
