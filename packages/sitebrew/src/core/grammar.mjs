import { readFileSync } from 'node:fs'
import { CANDIDATE_IDS, isRecord, mergeBrand } from './ir.mjs'
import { errorWithCode } from './project.mjs'
import { layoutFor } from './layout-profiles.mjs'
import { inferTrade, tradeProfile } from './trade.mjs'
import { HERO_TOPOLOGIES, TOPOLOGY_FAMILIES } from '../compiler/topologies/index.mjs'

export const WIDGET_REGISTRY = Object.freeze(Object.fromEntries([
  ['widget-pricing-calculator', { items: 'plans', controls: 'billing-cycle', archetypes: ['saas', 'pricing', 'commerce'] }],
  ['widget-menu-filter', { items: 'items', controls: 'category-filter', archetypes: ['restaurant', 'store', 'local'] }],
  ['widget-schedule-slots', { items: 'slots', controls: 'slot-selection', archetypes: ['clinic', 'medical', 'academy', 'salon', 'booking'] }],
  ['widget-faq-search', { items: 'items', controls: 'search', archetypes: ['general', 'public', 'brand', 'faq'] }],
  ['widget-before-after', { items: 'metrics', controls: 'comparison', archetypes: ['portfolio', 'studio', 'detail'] }],
].map(([id, descriptor]) => [id, Object.freeze({ ...descriptor, archetypes: Object.freeze(descriptor.archetypes) })])))

const assets = new URL('../../assets/', import.meta.url)
let bundledRecipes
function recipes(includeDashboardOnly = false) {
  bundledRecipes ??= JSON.parse(readFileSync(new URL('manifest.json', assets), 'utf8')).recipes
    .filter(({ active, status }) => active !== false && status !== 'inactive')
    .map(({ id }) => {
      const { name, mood, axes, archetypes, colorLogic, signature, dashboardOnly } =
        JSON.parse(readFileSync(new URL('recipes/' + id + '/metadata.json', assets), 'utf8'))
      return { id, name, mood, axes, archetypes, colorLogic, signature, dashboardOnly }
    })
  return includeDashboardOnly ? bundledRecipes : bundledRecipes.filter((recipe) => !recipe.dashboardOnly)
}

export const listActiveRecipes = ({ includeDashboardOnly = false } = {}) => structuredClone(recipes(includeDashboardOnly))
const recipeMap = () => new Map(recipes(true).map((recipe) => [recipe.id, recipe]))
const pairs = [['a', 'b'], ['a', 'c'], ['b', 'c']]
const axisGroups = new Set(['button', 'display', 'header', 'input', 'radius', 'shadow', 'surface', 'table', 'texture'])
const generalHeroes = ['hero/banded-full-bleed', 'hero/editorial-statement', 'hero/centered-proof-panel']
const productHeroes = ['hero/screenshot-window', 'hero/twin-panels', 'hero/illustration-scene']
const technicalHeroes = ['hero/narrow-title-wide-window', 'hero/crop-marks-typed-title', 'hero/layered-landscape-logotype']

export function computeCandidateDistance(c1, c2, { recipesMap = recipeMap() } = {}) {
  const axesFor = (candidate) => {
    const recipe = recipesMap instanceof Map ? recipesMap.get(candidate.recipeId) : recipesMap[candidate.recipeId]
    return { ...recipe?.axes, ...candidate.axes }
  }
  const a = axesFor(c1)
  const b = axesFor(c2)
  const diffAxes = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()
    .filter((key) => axisGroups.has(key) && a[key]?.toLowerCase() !== b[key]?.toLowerCase())
  if ((c1.brandOverrides?.mode ?? 'light') !== (c2.brandOverrides?.mode ?? 'light')) diffAxes.push('mode')
  return { diffAxes, minAxesMet: diffAxes.length >= 2,
    materialBonus: diffAxes.includes('surface') || diffAxes.includes('texture') }
}

export function candidateDistances(candidates = {}, mode = 'light') {
  const recipesMap = recipeMap()
  const effective = (id) => ({
    ...candidates[id], brandOverrides: { mode, ...candidates[id].brandOverrides },
  })
  return Object.fromEntries(pairs.map(([x, y]) => [x + y, candidates[x] && candidates[y] &&
    recipesMap.has(candidates[x].recipeId) && recipesMap.has(candidates[y].recipeId)
    ? computeCandidateDistance(effective(x), effective(y), { recipesMap })
    : { diffAxes: [], minAxesMet: false, materialBonus: false }]))
}

function referenceOverrides(dna) {
  if (!isRecord(dna)) return {}
  const colors = Array.isArray(dna.colors)
    ? Object.fromEntries(dna.colors.slice(0, 2).map((value, index) => [index ? 'secondary' : 'primary', value]))
    : dna.colors
  const fonts = Array.isArray(dna.fonts) ? (dna.fonts.length ? { display: dna.fonts[0], body: dna.fonts[1] ?? dna.fonts[0] } : undefined)
    : dna.fonts
  const radius = dna.radiusHint ?? dna.radius
  return { ...(isRecord(colors) && Object.keys(colors).length ? { colors } : {}),
    ...(isRecord(fonts) ? { fonts } : {}),
    ...(['none', 'sm', 'md', 'lg', 'full'].includes(radius) ? { radius } : {}),
    ...(['light', 'dark', 'system'].includes(dna.mode) ? { mode: dna.mode } : {}) }
}

const hasEntries = (value) => Object.values(value ?? {}).some((v) => Array.isArray(v) ? v.length : v != null && v !== '')

// Fill the widget from section data when the brief gave no widgetProps; the renderer hides a widget that stays empty.
function widgetPropsFor(componentId, contentCore) {
  if (hasEntries(contentCore.widgetProps)) return contentCore.widgetProps
  const props = Object.values(contentCore.sections ?? {}).map((section) => section?.props ?? {})
  const first = (...keys) => props.map((p) => keys.map((k) => p[k]).find((v) => Array.isArray(v) && v.length)).find(Boolean)
  const derived = {
    'widget-pricing-calculator': { plans: first('plans', 'tiers')?.filter((plan) => plan?.monthly ?? plan?.monthlyPrice) },
    'widget-menu-filter': { items: first('items', 'features', 'cards')?.filter((item) => item?.category)
      .map((item) => ({ ...item, name: item.name ?? item.title })) },
  }[componentId]
  return hasEntries(derived) ? derived : null
}

export function generateCandidateDeltas({ brief = {}, contentCore = {}, referenceDna = null, deltas = {} } = {}) {
  const archetype = String(contentCore.archetypePreset ?? brief.archetypePreset ?? 'general').toLowerCase()
  const active = listActiveRecipes({ includeDashboardOnly: archetype === 'dashboard' })
  const map = new Map(active.map((recipe) => [recipe.id, recipe]))
  const mode = contentCore.brand?.mode ?? brief.brand?.mode ?? 'light'
  const frontierDisplay = ['dashboard', 'public'].includes(archetype) ? 'D1' : 'D2'
  const profile = tradeProfile(inferTrade({ brief, contentCore }))
  // Monospace display faces read as developer tools; only technical archetypes keep them.
  const monoDisplay = new Set(['r1-measure', 'r10-console', 'r6-civic'])
  const tradeRank = (recipe) => { const at = profile?.recipes.indexOf(recipe.id) ?? -1; return at === -1 ? 99 : at }
  const ranked = active.sort((x, y) => Number(Boolean(y.dashboardOnly)) - Number(Boolean(x.dashboardOnly)) ||
    tradeRank(x) - tradeRank(y) ||
    (profile || !['saas', 'dashboard', 'public', 'docs'].includes(archetype)
      ? Number(monoDisplay.has(x.id)) - Number(monoDisplay.has(y.id)) : 0) ||
    Number(y.archetypes.includes(archetype)) - Number(x.archetypes.includes(archetype)))
  const componentId = Object.keys(WIDGET_REGISTRY).find((id) => WIDGET_REGISTRY[id].archetypes.includes(archetype))
    ?? 'widget-faq-search'
  const widgetProps = widgetPropsFor(componentId, contentCore)
  const supplied = { ...brief.candidates, ...contentCore.candidates, ...deltas }
  for (const id of Object.keys(supplied)) {
    const patch = supplied[id]
    if (!CANDIDATE_IDS.includes(id) || !isRecord(patch) ||
        (patch.brandOverrides !== undefined && !isRecord(patch.brandOverrides)) ||
        (patch.recipeId !== undefined && !map.has(patch.recipeId)) ||
        (patch.axes !== undefined && (!isRecord(patch.axes) || Object.entries(patch.axes).some(([key, value]) =>
          !axisGroups.has(key) || typeof value !== 'string' || !/^[a-z]\d+$/i.test(value))))) {
      throw errorWithCode('INVALID_INPUT', 'Use active recipes and supported style axes.')
    }
  }
  const heroes = ['dashboard', 'docs', 'public'].includes(archetype) ? technicalHeroes
    : ['saas', 'pricing', 'commerce', 'store', 'portfolio', 'studio'].includes(archetype) ? productHeroes : generalHeroes
  const pinnedHeroes = new Map()
  const usedHeroes = new Set()
  for (const id of CANDIDATE_IDS) {
    const hero = supplied[id]?.heroTopology
    if (hero === undefined || usedHeroes.has(hero)) continue
    if (typeof hero !== 'string' || !Object.hasOwn(HERO_TOPOLOGIES, hero)) {
      throw errorWithCode('INVALID_INPUT', 'Use registered hero topologies for the candidates.')
    }
    pinnedHeroes.set(id, hero)
    usedHeroes.add(hero)
  }
  const heroByCandidate = Object.fromEntries(CANDIDATE_IDS.map((id, index) => {
    const needsNewFamily = usedHeroes.size === 2 && new Set([...usedHeroes].map((key) => TOPOLOGY_FAMILIES[key])).size === 1
    const hero = pinnedHeroes.get(id) ?? [heroes[index], ...heroes, ...Object.keys(HERO_TOPOLOGIES)]
      .find((key) => !usedHeroes.has(key) && (!needsNewFamily ||
        ![...usedHeroes].some((used) => TOPOLOGY_FAMILIES[used] === TOPOLOGY_FAMILIES[key])))
    usedHeroes.add(hero)
    return [id, hero]
  }))
  const referenceBrand = referenceOverrides(referenceDna)
  const modeFor = (id) => supplied[id]?.brandOverrides?.mode ?? (id === 'b' ? referenceBrand.mode : undefined) ?? mode
  const darkCandidate = profile?.allowDark === false && supplied.c?.brandOverrides?.mode === undefined ? undefined
    : supplied.c?.brandOverrides?.mode === undefined ? 'c'
    : CANDIDATE_IDS.some((id) => modeFor(id) === 'dark') ? undefined
      : ['b', 'a'].find((id) => supplied[id]?.brandOverrides?.mode === undefined)
  const layoutSections = { ...brief.sections, ...contentCore.sections }
  const layoutDelta = (id) => {
    const { sectionOverrides, sectionOrder } = layoutFor(id, { pages: contentCore.pages ?? brief.pages ?? [], sections: layoutSections })
    return { ...(Object.keys(sectionOverrides).length ? { sectionOverrides } : {}),
      ...(Object.keys(sectionOrder).length ? { sectionOrder } : {}) }
  }
  const build = (id, recipe) => {
    const patch = supplied[id] ?? {}
    const brand = id === 'b' ? referenceBrand : {}
    const brandOverrides = Object.keys(brand).length && patch.brandOverrides !== undefined
      ? mergeBrand(brand, patch.brandOverrides) : patch.brandOverrides ?? brand
    return {
      label: { a: 'Proven Craft', b: 'Reference-Synthesized', c: 'Bespoke Frontier' }[id],
      ...(id === 'c' ? { widget: { kind: 'widget', componentId, props: widgetProps ?? {} } } : {}),
      ...(patch.sectionOverrides === undefined ? layoutDelta(id) : {}),
      ...patch, recipeId: recipe.id,
      heroTopology: heroByCandidate[id],
      axes: { ...(id === 'c' ? { surface: recipe.axes.surface === 'C3' ? 'C2' : 'C3', display: frontierDisplay } : {}), ...patch.axes },
      copyDelta: patch.copyDelta === undefined ? {} : patch.copyDelta,
      ...(id === darkCandidate ? { brandOverrides: { ...brandOverrides, mode: 'dark' } }
        : Object.keys(brandOverrides).length ? { brandOverrides } : {}),
    }
  }
  const options = Object.fromEntries(CANDIDATE_IDS.map((id) => [id,
    (supplied[id]?.recipeId ? [map.get(supplied[id].recipeId)] : ranked).map((recipe) => build(id, recipe))]))
  const distance = (x, y) => computeCandidateDistance(
    { ...x, brandOverrides: { mode, ...x.brandOverrides } },
    { ...y, brandOverrides: { mode, ...y.brandOverrides } }, { recipesMap: map })
  const diverse = (id, options, previous) => options.map((candidate) => ({
    candidate, distances: previous.map((other) => distance(candidate, other)),
  })).filter(({ candidate, distances }) => distances.every(({ diffAxes }) => diffAxes.filter((axis) => axis !== 'mode').length >= 2) &&
    previous.every((other, index) => other.recipeId !== candidate.recipeId ||
      // Older callers can explicitly pin a recipe for multiple dedicated variants.
      (supplied[id]?.recipeId === candidate.recipeId && supplied[CANDIDATE_IDS[index]]?.recipeId === candidate.recipeId)))
    .sort((x, y) => y.distances.filter((item) => item.materialBonus).length -
      x.distances.filter((item) => item.materialBonus).length).map(({ candidate }) => candidate)
  for (const a of options.a) {
    for (const b of diverse('b', options.b, [a])) {
      const c = diverse('c', options.c, [a, b])[0]
      if (c) return { a, b, c }
    }
  }
  throw errorWithCode('CANDIDATE_DISTANCE', 'Candidate overrides must leave at least two style axes between each pair.')
}
