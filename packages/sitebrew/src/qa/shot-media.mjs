import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export function withFileMedia(renderedByCandidate, roots) {
  const bases = roots.filter(Boolean)
  const toFileUrl = (path) => {
    const relative = path.split('/').map(decodeURIComponent).join('/')
    const base = bases.find((root) => existsSync(join(root, relative)))
    return base ? pathToFileURL(join(base, relative)).href : null
  }
  const fix = (html) => String(html)
    .replace(/(\s(?:src|href)=")\/media\/([^"]+)"/g, (all, lead, path) => {
      const resolved = toFileUrl(path)
      return resolved ? lead + resolved + '"' : all
    })
    .replace(/(<(?:img|source)\b[^>]*?\ssrcset=")([^"]+)"/gi, (all, lead, value) => {
      const next = value.split(',').map((entry) => {
        const trimmed = entry.trim()
        if (!trimmed) return trimmed
        const space = trimmed.search(/\s/)
        const url = space === -1 ? trimmed : trimmed.slice(0, space)
        const desc = space === -1 ? '' : trimmed.slice(space)
        if (!url.startsWith('/media/')) return trimmed
        const resolved = toFileUrl(url.slice(7))
        return (resolved ?? url) + desc
      }).join(', ')
      return lead + next + '"'
    })
  return Object.fromEntries(Object.entries(renderedByCandidate ?? {}).map(([id, pages]) => [id, pages.map((page) => ({ ...page, html: fix(page.html) }))]))
}
