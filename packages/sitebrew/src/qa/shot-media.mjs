import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// The pictures of a draft are taken from a page opened as a local file, where /media/<path> points nowhere and every photo shows as
// a broken image. Point each one at the real file instead (the project folder, then the media folder), for the pictures only.
export function withFileMedia(renderedByCandidate, roots) {
  const bases = roots.filter(Boolean)
  const fix = (html) => String(html).replace(/(\s(?:src|href)=")\/media\/([^"]+)"/g, (all, lead, path) => {
    const relative = path.split('/').map(decodeURIComponent).join('/')
    const base = bases.find((root) => existsSync(join(root, relative)))
    return base ? lead + pathToFileURL(join(base, relative)).href + '"' : all
  })
  return Object.fromEntries(Object.entries(renderedByCandidate ?? {}).map(([id, pages]) => [id, pages.map((page) => ({ ...page, html: fix(page.html) }))]))
}
