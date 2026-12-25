
import { COLOR_HELP, isCssColor } from './color.mjs'
import { isSafeRelativePath } from './safe-path.mjs'
import { inferTrade } from './trade.mjs'

export const SCHEMA_VERSION = '2.0.0'
export const CANDIDATE_IDS = ['a', 'b', 'c']
export const ASSET_SOURCES = ['user-file', 'custom-media', 'ai-gen', 'agent-gen', 'pexels', 'stock-free', 'empty']
export const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
// Turns validateSiteIR errors (field paths) into one message the caller can act on.
const FORM_HELP = 'forms.submitForm is { provider: "formspree" | "web3forms" | "cf-worker", enabled: true, endpoint: "https://..." } (Formspree: https://formspree.io/f/<id>; Web3Forms: accessKey and no endpoint is fine). The endpoint must start with https:// and have no spaces.'
export function describeIrErrors(errors) {
  const shown = errors.slice(0, 5).join(', ') + (errors.length > 5 ? ` and ${errors.length - 5} more` : '')
  return `Site IR validation failed at ${shown}.` + (errors.some((path) => path.includes('.colors')) ? ' ' + COLOR_HELP : '') +
    (errors.some((path) => path.includes('forms.submitForm')) ? ' ' + FORM_HELP : '')
}
export const nonempty = (value) => typeof value === 'string' && value.trim() !== ''
export const isRevision = (value) => Number.isSafeInteger(value) && value > 0

const strings = (value) => Array.isArray(value) && value.every(nonempty)
const oneOf = (...values) => (value) => values.includes(value)
const string = (value) => typeof value === 'string'
const boolean = (value) => typeof value === 'boolean'
const fact = (value) => value === null || string(value) || boolean(value) || Number.isFinite(value)
const route = (value) => string(value) && /^\/(?!\/)[^\s\\?#]*$/.test(value)

function validateBrand(brand, at, field, partial = false) {
  field(brand, 'name', nonempty, at, partial)
  field(brand, 'logo', (value) => isRecord(value) && ['svg', 'file'].includes(value.type) &&
    (value.type === 'file' ? isSafeRelativePath(value.value) : nonempty(value.value)) && string(value.alt), at, true)
  field(brand, 'colors', isRecord, at, partial)
  if (isRecord(brand.colors)) {
    for (const key of ['primary', 'primary-foreground', 'secondary', 'accent', 'ink', 'surface']) {
      field(brand.colors, key, nonempty, at + '.colors', true)
    }
    for (const mode of ['light', 'dark']) field(brand.colors, mode, isRecord, at + '.colors', true)
    for (const [key, value] of Object.entries(brand.colors)) {
      if (isRecord(value)) {
        for (const [name, scoped] of Object.entries(value)) field({ [name]: scoped }, name, isCssColor, at + '.colors.' + key)
      } else field(brand.colors, key, isCssColor, at + '.colors')
    }
  }
  field(brand, 'fonts', isRecord, at, partial)
  if (isRecord(brand.fonts)) {
    for (const key of ['display', 'displayKo', 'body', 'mono']) field(brand.fonts, key, nonempty, at + '.fonts', true)
  }
  field(brand, 'radius', oneOf('none', 'sm', 'md', 'lg', 'full'), at, true)
  field(brand, 'density', oneOf('compact', 'balanced', 'airy'), at, partial)
  field(brand, 'mode', oneOf('light', 'dark', 'system'), at, partial)
}

function validForm(value) {
  if (!isRecord(value) || !['cf-worker', 'formspree', 'web3forms', 'launch-addon'].includes(value.provider) ||
      !boolean(value.enabled)) return false
  if (value.accessKey !== undefined && (value.provider !== 'web3forms' || !/^[a-zA-Z0-9-]{1,120}$/.test(value.accessKey))) return false
  if (value.endpoint === undefined) return !value.enabled || value.provider === 'launch-addon' ||
    (value.provider === 'web3forms' && nonempty(value.accessKey))
  if (!nonempty(value.endpoint) || /[\s\\]/.test(value.endpoint)) return false
  if (value.provider === 'launch-addon' && route(value.endpoint)) return true
  if (!/^https:\/\//i.test(value.endpoint)) return false
  try {
    const url = new URL(value.endpoint)
    return url.protocol === 'https:' && !url.username && !url.password
  } catch {
    return false
  }
}

function validContact(value) {
  if (!isRecord(value) || !nonempty(value.value) || /[\r\n]/.test(value.value)) return false
  if (value.type === 'mailto') return /^[^@\s:/?#%&]+@[^@\s:/?#%&]+\.[^@\s:/?#%&]+$/.test(value.value.replace(/^mailto:/i, ''))
  return value.type === 'tel' && /^\+?[\d(). -]*\d[\d(). -]*$/.test(value.value.replace(/^tel:/i, ''))
}

function validateSections(sections, assets, at, field, errors) {
  for (const [id, section] of Object.entries(sections)) {
    const location = at + '.' + id
    if (!isRecord(section)) {
      errors.push(location)
      continue
    }
    field(section, 'id', (value) => nonempty(value) && value === id, location)
    field(section, 'kind', oneOf('block', 'widget', 'l2-custom'), location)
    field(section, 'componentId', nonempty, location)
    field(section, 'hidden', boolean, location, true)
    field(section, 'topologyId', nonempty, location, true)
    field(section, 'props', isRecord, location)
    field(section, 'assetIds', (ids) => strings(ids) && ids.every((assetId) => Object.hasOwn(assets, assetId)), location)
    field(section, 'factRefs', strings, location)
  }
}

export function validateSiteIR(ir) {
  const errors = []
  if (!isRecord(ir)) return { valid: false, errors: ['Site IR must be an object.'] }
  const field = (object, key, accepts, at = 'ir', optional = false) => {
    if (!(optional && object[key] === undefined) && !accepts(object[key])) errors.push(at + '.' + key)
  }
  field(ir, 'schemaVersion', oneOf(SCHEMA_VERSION))
  field(ir, 'projectId', nonempty)
  field(ir, 'revision', isRevision)
  field(ir, 'restoredFromRevision', (value) => isRevision(value) && value < ir.revision, 'ir', true)
  field(ir, 'locale', nonempty)
  field(ir, 'locales', (value) => strings(value) && value.includes(ir.locale) &&
    value.every((locale) => /^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/i.test(locale)) &&
    new Set(value.map((locale) => locale.toLowerCase())).size === value.length, 'ir', true)
  field(ir, 'siteUrl', nonempty, 'ir', true)
  field(ir, 'archetypePreset', nonempty)
  field(ir, 'brand', isRecord)
  if (isRecord(ir.brand)) validateBrand(ir.brand, 'ir.brand', field)
  field(ir, 'verifiedFacts', (value) => isRecord(value) && Object.values(value).every(fact))
  field(ir, 'sampleFactPaths', strings)

  const sections = isRecord(ir.sections) ? ir.sections : {}
  const assets = isRecord(ir.assets) ? ir.assets : {}
  field(ir, 'sections', isRecord)
  field(ir, 'assets', isRecord)
  validateSections(sections, assets, 'ir.sections', field, errors)
  for (const [id, asset] of Object.entries(assets)) {
    const at = 'ir.assets.' + id
    if (!isRecord(asset)) {
      errors.push(at)
      continue
    }
    field(asset, 'id', (value) => nonempty(value) && value === id, at)
    field(asset, 'slotType', oneOf('decorative', 'real-required'), at)
    field(asset, 'source', oneOf(...ASSET_SOURCES), at)
    field(asset, 'path', (path) => isSafeRelativePath(path) || (asset.source === 'empty' && path == null), at)
    field(asset, 'alt', string, at)
    field(asset, 'previewOnly', (value) => boolean(value) && (
      value || asset.slotType !== 'real-required' || asset.source === 'user-file'
    ), at)
  }

  const pageRoutes = new Set()
  const pageIds = new Set()
  field(ir, 'pages', (value) => Array.isArray(value) && value.length > 0)
  for (const [index, page] of (Array.isArray(ir.pages) ? ir.pages : []).entries()) {
    const at = 'ir.pages.' + index
    if (!isRecord(page)) {
      errors.push(at)
      continue
    }
    field(page, 'id', (value) => nonempty(value) && !pageIds.has(value), at)
    field(page, 'route', (value) => route(value) && !pageRoutes.has(value), at)
    field(page, 'title', nonempty, at)
    field(page, 'description', string, at, true)
    field(page, 'sectionIds', (ids) => strings(ids) && ids.every((id) => Object.hasOwn(sections, id)), at)
    field(page, 'legal', boolean, at, true)
    pageRoutes.add(page.route)
    pageIds.add(page.id)
  }

  field(ir, 'globals', isRecord)
  if (isRecord(ir.globals)) {
    for (const key of ['headerSectionId', 'footerSectionId']) {
      field(ir.globals, key, (id) => nonempty(id) && Object.hasOwn(sections, id), 'ir.globals')
    }
    field(ir.globals, 'navRoutes', (routes) => strings(routes) && routes.every((item) => pageRoutes.has(item)), 'ir.globals')
  }

  field(ir, 'forms', isRecord)
  if (isRecord(ir.forms)) {
    field(ir.forms, 'contactLink', validContact, 'ir.forms', true)
    field(ir.forms, 'submitForm', validForm, 'ir.forms', true)
  }
  field(ir, 'customModules', (modules) => Array.isArray(modules) && modules.every((module) =>
    isRecord(module) && nonempty(module.id) && pageIds.has(module.pageId) && Object.hasOwn(sections, module.sectionId) &&
    isSafeRelativePath(module.path) && (module.files === undefined ||
      (Array.isArray(module.files) && module.files.includes(module.path) && module.files.every(isSafeRelativePath)))) &&
    new Set(modules.map((module) => module.id)).size === modules.length)

  field(ir, 'candidates', isRecord, 'ir', true)
  field(ir, 'selectedCandidate', (id) => CANDIDATE_IDS.includes(id) &&
    isRecord(ir.candidates) && Object.hasOwn(ir.candidates, id), 'ir', true)
  if (isRecord(ir.candidates)) {
    if (Object.keys(ir.candidates).length !== CANDIDATE_IDS.length) errors.push('ir.candidates')
    for (const id of CANDIDATE_IDS) {
      const delta = ir.candidates[id]
      const at = 'ir.candidates.' + id
      if (!isRecord(delta)) {
        errors.push(at)
        continue
      }
      field(delta, 'recipeId', nonempty, at)
      field(delta, 'heroTopology', nonempty, at, true)
      field(delta, 'axes', (value) => isRecord(value) && Object.values(value).every(nonempty), at)
      field(delta, 'copyDelta', (value) => isRecord(value) && Object.values(value).every(string), at)
      field(delta, 'brandOverrides', isRecord, at, true)
      if (isRecord(delta.brandOverrides)) validateBrand(delta.brandOverrides, at + '.brandOverrides', field, true)
      field(delta, 'widget', (widget) => isRecord(widget) && widget.kind === 'widget' &&
        nonempty(widget.componentId) && isRecord(widget.props), at, true)
      field(delta, 'sectionOverrides', isRecord, at, true)
      // Agent-written page: the full safety check runs in design/index.mjs (render and truth gate); here only its shape.
      field(delta, 'design', (design) => isRecord(design) && isRecord(design.pages) && Object.values(design.pages).every(string) &&
        (design.css === undefined || string(design.css)) && (design.concept === undefined || string(design.concept)) &&
        (design.fonts === undefined || strings(design.fonts)), at, true)
      field(delta, 'sectionOrder', (order) => isRecord(order) && Object.values(order).every((ids) =>
        Array.isArray(ids) && ids.every(nonempty)), at, true)
      if (!isRecord(delta.sectionOverrides)) continue
      for (const [key, override] of Object.entries(delta.sectionOverrides)) {
        if (!Object.hasOwn(sections, key) || !isRecord(override)) {
          errors.push(at + '.sectionOverrides.' + key)
          continue
        }
        validateSections({ [key]: { ...sections[key], ...override } }, assets, at + '.sectionOverrides', field, errors)
      }
    }
  }
  return { valid: errors.length === 0, errors }
}

export function mergeBrand(base, patch) {
  if (patch !== undefined && (!isRecord(patch) ||
      ['colors', 'fonts'].some((key) => Object.hasOwn(patch, key) && !isRecord(patch[key])))) {
    throw Object.assign(new Error('Use objects for brand, brand colors and brand fonts.'), { code: 'INVALID_INPUT' })
  }
  const colors = { ...base.colors, ...patch?.colors }
  for (const mode of ['light', 'dark']) {
    if (isRecord(base.colors?.[mode]) && isRecord(patch?.colors?.[mode])) {
      colors[mode] = { ...base.colors[mode], ...patch.colors[mode] }
    }
  }
  return {
    ...base, ...patch,
    colors,
    fonts: { ...base.fonts, ...patch?.fonts },
  }
}

export function mergeSections(sections, overrides = {}) {
  const result = { ...sections }
  for (const [id, override] of Object.entries(overrides)) {
    if (!Object.hasOwn(result, id) || !isRecord(override) ||
        (Object.hasOwn(override, 'props') && !isRecord(override.props))) {
      throw Object.assign(new Error('Section override must address an existing section and use object props.'), { code: 'INVALID_INPUT' })
    }
    result[id] = { ...result[id], ...override, props: { ...result[id].props, ...override.props } }
  }
  return result
}

function applyCopy(section, copy) {
  const hero = /(?:^|[/:_-])hero(?:$|[/:_-])/i.test(section.componentId)
  const cta = /(?:^|[/:_-])cta(?:$|[/:_-])/i.test(section.componentId)
  if (!hero && !cta) return section
  const props = { ...section.props }
  for (const key of hero ? ['headline', 'subheadline', 'ctaLabel'] : ['ctaLabel']) {
    if (typeof copy[key] === 'string') props[key] = copy[key]
  }
  return { ...section, props }
}

export function resolveCandidate(ir, candidateId = ir.selectedCandidate ?? 'a') {
  const id = candidateId ?? ir.selectedCandidate ?? 'a'
  if (!CANDIDATE_IDS.includes(id)) throw new RangeError('Unknown candidate: ' + id)
  const delta = ir.candidates?.[id]
  const sections = mergeSections(Object.fromEntries(Object.entries(ir.sections)
    .map(([key, section]) => [key, applyCopy(section, delta?.copyDelta ?? {})])), delta?.sectionOverrides)
  for (const [key, override] of Object.entries(delta?.sectionOverrides ?? {})) {
    if (override.topologyId) sections[key] = { ...sections[key], topologyOverride: override.topologyId }
  }
  const pages = ir.pages.map((page) => {
    const order = delta?.sectionOrder?.[page.id]
    return Array.isArray(order) && order.length === page.sectionIds.length &&
      order.every((sectionId) => page.sectionIds.includes(sectionId)) ? { ...page, sectionIds: order } : page
  })
  const pageIndex = pages.findIndex((page) => page.route === '/' && !page.legal)
  if (delta?.widget?.kind === 'widget' && pageIndex !== -1) {
    let widgetId = 'frontier-widget'
    while (Object.hasOwn(sections, widgetId)) widgetId += '-extra'
    sections[widgetId] = { ...delta.widget, id: widgetId, assetIds: [], factRefs: [] }
    pages[pageIndex] = { ...pages[pageIndex], sectionIds: [...pages[pageIndex].sectionIds, widgetId] }
  }
  return structuredClone({
    candidateId: id, recipeId: delta?.recipeId, axes: delta?.axes ?? {},
    ...(delta?.heroTopology ? { heroTopology: delta.heroTopology } : {}),
    ...(delta?.design ? { design: delta.design } : {}),
    locale: ir.locale, ...(ir.trade === undefined ? {} : { trade: ir.trade }), ...(ir.locales === undefined ? {} : { locales: ir.locales }), verifiedFacts: ir.verifiedFacts,
    brand: mergeBrand(ir.brand, delta?.brandOverrides), globals: ir.globals, pages,
    sections,
    assets: ir.assets, forms: ir.forms, customModules: ir.customModules,
  })
}

const recipes = { a: 'r1-measure', b: 'r5-celadon', c: 'r12-spectrum' }
const textProps = (core) => Object.fromEntries(['headline', 'subheadline', 'ctaLabel']
  .filter((key) => Object.hasOwn(core, key)).map((key) => [key, core[key]]))
const defaultSection = (id, props = {}) => ({ id, kind: 'block', componentId: id, props, assetIds: [], factRefs: [] })

export function composeSiteIRFromBrief({ projectId, brief = {}, contentCore = {}, deltas }) {
  const input = { ...brief, ...contentCore }
  for (const source of [brief, contentCore]) {
    for (const field of ['verifiedFacts', 'globals', 'sections', 'assets', 'candidates', 'forms']) {
      if (source[field] !== undefined && !isRecord(source[field])) {
        throw Object.assign(new Error(field + ' must be an object.'), { code: 'INVALID_INPUT' })
      }
    }
  }
  if (input.pages !== undefined && (!Array.isArray(input.pages) || !input.pages.every(isRecord))) {
    throw Object.assign(new Error('pages must be an array of objects.'), { code: 'INVALID_INPUT' })
  }
  const defaults = {
    name: input.name ?? input.brandName ?? 'Sitebrew',
    colors: {}, fonts: {},
    density: 'balanced', mode: 'light',
  }
  const brand = mergeBrand(mergeBrand(defaults, brief.brand), contentCore.brand)
  const globals = {
    headerSectionId: 'header', footerSectionId: 'footer',
    navRoutes: input.pages?.map((page) => page.route) ?? ['/'], ...brief.globals, ...contentCore.globals,
  }
  if (!nonempty(globals.headerSectionId) || !nonempty(globals.footerSectionId)) {
    throw Object.assign(new Error('Global section IDs must be nonempty strings.'), { code: 'INVALID_INPUT' })
  }
  const sections = { ...brief.sections, ...contentCore.sections }
  const verifiedFacts = { ...brief.verifiedFacts, ...contentCore.verifiedFacts }
  for (const id of [globals.headerSectionId, globals.footerSectionId]) {
    if (!Object.hasOwn(sections, id)) Object.defineProperty(sections, id, {
      // A generated footer repeats the contact facts the owner already verified.
      value: id === globals.footerSectionId
        ? { ...defaultSection(id), factRefs: ['address', 'phone', 'hours'].filter((key) => nonempty(verifiedFacts[key])) }
        : defaultSection(id), enumerable: true, writable: true, configurable: true,
    })
  }
  if (input.pages === undefined && !Object.hasOwn(sections, 'hero')) sections.hero = defaultSection('hero', textProps(input))
  if (deltas !== undefined && !isRecord(deltas)) {
    throw Object.assign(new Error('Candidate deltas must be an object.'), { code: 'INVALID_INPUT' })
  }
  const suppliedDeltas = { ...brief.candidates, ...contentCore.candidates, ...deltas }
  const candidates = { ...suppliedDeltas }
  for (const id of CANDIDATE_IDS) {
    if (Object.hasOwn(suppliedDeltas, id) && !isRecord(suppliedDeltas[id])) {
      throw Object.assign(new Error('Candidate delta must be an object: ' + id), { code: 'INVALID_INPUT' })
    }
    candidates[id] = { recipeId: recipes[id], axes: {}, copyDelta: {}, ...suppliedDeltas[id] }
  }
  return structuredClone({
    schemaVersion: SCHEMA_VERSION, projectId, revision: 1,
    locale: input.locale ?? 'ko', ...(input.locales === undefined ? {} : { locales: input.locales }),
    ...(input.siteUrl === undefined ? {} : { siteUrl: input.siteUrl }),
    archetypePreset: input.archetypePreset ?? 'general', brand,
    ...(inferTrade({ brief, contentCore }) ? { trade: inferTrade({ brief, contentCore }) } : {}),
    verifiedFacts: { ...brief.verifiedFacts, ...contentCore.verifiedFacts },
    sampleFactPaths: input.sampleFactPaths ?? [],
    globals, pages: input.pages ?? [{ id: 'home', route: '/', title: brand.name, sectionIds: ['hero'] }],
    sections, assets: { ...brief.assets, ...contentCore.assets }, candidates,
    ...(input.selectedCandidate === undefined ? {} : { selectedCandidate: input.selectedCandidate }),
    customModules: input.customModules ?? [], forms: { ...brief.forms, ...contentCore.forms },
  })
}
