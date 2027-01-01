import { join } from 'node:path'
import { hostFonts } from './font-host.mjs'
import { fontNeeds } from './nextjs.mjs'

export async function prepareHostedFonts({ selfHostFonts, env = process.env, fetchImpl, ...options }) {
  if (selfHostFonts === false || env?.SITEBREW_FONTS === 'cdn') return undefined
  try {
    const needs = fontNeeds({ ...options, env })
    if (!needs.links.length) return undefined
    const hosted = await hostFonts({ ...needs, cacheDir: join(options.projectRoot, '.sitebrew', 'font-cache'), fetchImpl })
    return { ...hosted, droppedLinks: hosted.fellBack.length ? [] : needs.unused }
  } catch (error) {
    return { files: {}, css: '', hostedLinks: [], hosted: [], fellBack: [], bytes: 0,
      notice: ['Fonts were not copied into the site (' + (error?.message ?? error) + '). The site loads them from the font servers.'] }
  }
}
