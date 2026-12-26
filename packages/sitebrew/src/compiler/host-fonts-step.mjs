// The step between "the owner asked to compile" and the compiler: learn what fonts the built site names, fetch them once (on the
// owner's computer) and hand the result to the compiler. It never stops a compile: whatever goes wrong becomes a notice.
import { join } from 'node:path'
import { hostFonts } from './font-host.mjs'
import { fontNeeds } from './nextjs.mjs'

export async function prepareHostedFonts({ selfHostFonts, env = process.env, fetchImpl, ...options }) {
  if (selfHostFonts === false || env?.SITEBREW_FONTS === 'cdn') return undefined
  try {
    const needs = fontNeeds({ ...options, env })
    if (!needs.links.length) return undefined
    const hosted = await hostFonts({ ...needs, cacheDir: join(options.projectRoot, '.sitebrew', 'font-cache'), fetchImpl })
    // Fallback families are dropped only when everything else was copied; after a failure every link stays as it was.
    return { ...hosted, droppedLinks: hosted.fellBack.length ? [] : needs.unused }
  } catch (error) {
    return { files: {}, css: '', hostedLinks: [], hosted: [], fellBack: [], bytes: 0,
      notice: ['Fonts were not copied into the site (' + (error?.message ?? error) + '). The site loads them from the font servers.'] }
  }
}
