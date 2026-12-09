import { readFileSync } from 'node:fs'
import { CANDIDATE_IDS, isRecord, mergeBrand } from './ir.mjs'
import { errorWithCode } from './project.mjs'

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
const recipeMap = () => new Map(recipes().map((recipe) => [recipe.id, recipe]))
const pairs = [['a', 'b'], ['a', 'c'], ['b', 'c']]
const axisGroups = new Set(['button', 'display', 'header', 'input', 'radius', 'shadow', 'surface', 'table', 'texture'])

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

export function generateCandidateDeltas({ brief = {}, contentCore = {}, referenceDna = null, deltas = {} } = {}) {
  const map = recipeMap()
  const archetype = String(contentCore.archetypePreset ?? brief.archetypePreset ?? 'general').toLowerCase()
  const mode = contentCore.brand?.mode ?? brief.brand?.mode ?? 'light'
  const frontierDisplay = ['dashboard', 'public'].includes(archetype) ? 'D1' : 'D2'
  const ranked = [...map.values()].sort((x, y) => Number(y.archetypes.includes(archetype)) - Number(x.archetypes.includes(archetype)))
  const componentId = Object.keys(WIDGET_REGISTRY).find((id) => WIDGET_REGISTRY[id].archetypes.includes(archetype))
    ?? 'widget-faq-search'
  const supplied = { ...brief.candidates, ...contentCore.candidates, ...deltas }
  for (const id of Object.keys(supplied)) {
    const patch = supplied[id]
    if (!CANDIDATE_IDS.includes(id) || !isRecord(patch) ||
        (patch.recipeId !== undefined && !map.has(patch.recipeId)) ||
        (patch.axes !== undefined && (!isRecord(patch.axes) || Object.entries(patch.axes).some(([key, value]) =>
          !axisGroups.has(key) || typeof value !== 'string' || !/^[a-z]\d+$/i.test(value))))) {
      throw errorWithCode('INVALID_INPUT', 'Use active recipes and supported style axes.')
    }
  }
  const build = (id, recipe) => {
    const patch = supplied[id] ?? {}
    const brand = id === 'b' ? referenceOverrides(referenceDna) : {}
    const brandOverrides = Object.keys(brand).length && patch.brandOverrides !== undefined
      ? mergeBrand(brand, patch.brandOverrides) : patch.brandOverrides ?? brand
    return {
      label: { a: 'Proven Craft', b: 'Reference-Synthesized', c: 'Bespoke Frontier' }[id],
      ...(id === 'c' ? { widget: { kind: 'widget', componentId, props: contentCore.widgetProps ?? {} } } : {}),
      ...patch, recipeId: recipe.id,
      axes: { ...(id === 'c' ? { surface: recipe.axes.surface === 'C3' ? 'C2' : 'C3', display: frontierDisplay } : {}), ...patch.axes },
      copyDelta: patch.copyDelta === undefined ? {} : patch.copyDelta,
      ...(Object.keys(brandOverrides).length ? { brandOverrides } : {}),
    }
  }
  const options = Object.fromEntries(CANDIDATE_IDS.map((id) => [id,
    (supplied[id]?.recipeId ? [map.get(supplied[id].recipeId)] : ranked).map((recipe) => build(id, recipe))]))
  const distance = (x, y) => computeCandidateDistance(
    { ...x, brandOverrides: { mode, ...x.brandOverrides } },
    { ...y, brandOverrides: { mode, ...y.brandOverrides } }, { recipesMap: map })
  const diverse = (id, options, previous) => options.map((candidate) => ({
    candidate, distances: previous.map((other) => distance(candidate, other)),
  })).filter(({ candidate, distances }) => distances.every((metric) => metric.minAxesMet) &&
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
