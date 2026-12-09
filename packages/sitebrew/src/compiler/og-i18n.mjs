import { errorWithCode } from '../core/project.mjs'
import { isHeroRegion } from './topologies/index.mjs'

const xmlEntities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }
const xml = (value) => String(value).replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
  .replace(/[&<>"']/g, (char) => xmlEntities[char])
const cardText = (value, length) => xml([...String(value).replace(/(?:(?:[a-z][a-z0-9+.-]*:)?\/\/|www\.)\S+/gi, '').trim()]
  .slice(0, length).join(''))

export function canonicalSiteUrl(value) {
  if (value === undefined) return undefined
  try {
    const url = new URL(value)
    if (typeof value !== 'string' || !['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
        url.search || url.hash || /[\s\\]/.test(value)) throw new Error()
    return url.href.replace(/\/+$/, '')
  } catch {
    throw errorWithCode('INVALID_SITE_URL', 'Provide an HTTP(S) site URL without credentials, query or fragment.')
  }
}

export const routePath = (route) => route.split('/').map(encodeURIComponent).join('/')
export const routeHref = (route, siteUrl = '') => siteUrl + routePath(route)
export const localizedRoute = (route, locale, primary) => locale === primary ? route : '/' + locale + (route === '/' ? '' : route)
export const routeAlternates = (route, view) => Object.fromEntries(view.locales.map((locale) =>
  [locale, localizedRoute(route, locale, view.locale)]))

export function ogAndCrawlFiles({ documents, tokens, siteUrl }) {
  const main = documents.find(({ page }) => page.route === '/') ?? documents[0]
  const visibleSections = main.sections.filter(({ hidden }) => !hidden)
  const hero = visibleSections.find(isHeroRegion) ?? visibleSections[0]
  const { primary, surface, ink } = tokens[tokens.mode === 'dark' ? 'dark' : 'light']
  const brand = cardText(main.brandName, 38)
  const headline = cardText(hero?.props.headline ?? main.page.title, 52)
  const sitemap = documents.map(({ page }) => ({ url: xml(routeHref(page.route, siteUrl)) }))
  const robots = { rules: { userAgent: '*', allow: '/' }, sitemap: routeHref('/sitemap.xml', siteUrl) }
  return {
    'app/sitemap.ts': `import type { MetadataRoute } from 'next'

export const dynamic = 'force-static'

export default function sitemap(): MetadataRoute.Sitemap {
  return ${JSON.stringify(sitemap)}
}
`,
    'app/robots.ts': `import type { MetadataRoute } from 'next'

export const dynamic = 'force-static'

export default function robots(): MetadataRoute.Robots {
  return ${JSON.stringify(robots)}
}
`,
    'public/og-card.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630" role="img">
  <title>${brand}</title>
  <rect width="1200" height="630" fill="${xml(surface)}"/>
  <rect x="84" y="118" width="72" height="12" fill="${xml(primary)}"/>
  <text x="84" y="226" fill="${xml(ink)}" font-family="sans-serif" font-size="52">${brand}</text>
  <text x="84" y="388" fill="${xml(ink)}" font-family="sans-serif" font-size="38">${headline}</text>
</svg>
`,
  }
}

export function optbrewHandoff({ projectRoot, view, documents, siteUrl, truthGate, archetypePreset }) {
  const truthGatePassed = truthGate.allowExternalPublish
  return {
    siteDir: projectRoot, ...(siteUrl ? { siteUrl } : {}), locale: view.locale, locales: view.locales ?? [view.locale],
    routes: documents.map(({ page }) => page.route),
    brandEntity: { name: view.brand.name, archetypePreset },
    verifiedFacts: view.verifiedFacts, readyForAudit: truthGatePassed, truthGatePassed,
  }
}
