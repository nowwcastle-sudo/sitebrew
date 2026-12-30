// One picture of the first screens of every candidate, desktop and phone side by side, so a chooser reads one image instead of a dozen.
// Pure Node PNG compositing (zero Chrome launches); nothing here judges the drafts.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { blit, createCanvas, decodePng, drawLabel, encodePng, fillRect, resizeRgba, strokeRect } from './png.mjs'

const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const DESKTOP_WIDTH = 460
const PHONE_WIDTH = 170
const PAD = 10
const LABEL_H = 22
const BG = [0x88, 0x88, 0x88, 0xff]
const CARD = [0xff, 0xff, 0xff, 0xff]
const BORDER = [0x44, 0x44, 0x44, 0xff]
const INK = [0x11, 0x11, 0x11, 0xff]

export const sheetHtml = (files) => {
  const ids = [...new Set(files.map(({ candidate }) => candidate))].sort()
  const pick = (id, view) => files.find((file) => file.candidate === id && file.route === '/' && file.view === view && file.scrolledTo === 0)
  const columns = ids.map((id) => {
    const desktop = pick(id, 'desktop'), phone = pick(id, 'phone')
    return `<div class="c"><b>${esc(id)}</b>${desktop ? `<img src="${pathToFileURL(desktop.path).href}" width="${DESKTOP_WIDTH}">` : ''}${phone ? `<img src="${pathToFileURL(phone.path).href}" width="${PHONE_WIDTH}">` : ''}</div>`
  })
  return `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#888;font:bold 20px sans-serif}.c{display:inline-block;vertical-align:top;margin:${PAD}px;background:#fff;padding:${PAD}px}.c img{display:block;margin-top:${PAD}px;border:1px solid #444}</style><body>${columns.join('')}</body>`
}

async function loadResized(file, targetWidth) {
  if (!file?.path) return null
  try {
    const decoded = decodePng(await readFile(file.path))
    const targetHeight = Math.max(1, Math.round(targetWidth * decoded.height / decoded.width))
    return resizeRgba(decoded, targetWidth, targetHeight)
  } catch {
    return null
  }
}

export async function contactSheet({ files, outDir, name = 'sheet.png' }) {
  if (!Array.isArray(files) || !files.some((file) => file.route === '/' && file.scrolledTo === 0)) return null
  const ids = [...new Set(files.map(({ candidate }) => candidate))].sort()
  const pick = (id, view) => files.find((file) => file.candidate === id && file.route === '/' && file.view === view && file.scrolledTo === 0)
  const columns = await Promise.all(ids.map(async (id) => ({
    id,
    desktop: await loadResized(pick(id, 'desktop'), DESKTOP_WIDTH),
    phone: await loadResized(pick(id, 'phone'), PHONE_WIDTH),
  })))
  if (!columns.some(({ desktop, phone }) => desktop || phone)) return null

  const cardWidth = DESKTOP_WIDTH + 2 * PAD
  const cardHeight = (col) => {
    let h = PAD + LABEL_H
    if (col.desktop) h += PAD + col.desktop.height + 2
    if (col.phone) h += PAD + col.phone.height + 2
    return h + PAD
  }
  const width = ids.length * (cardWidth + PAD) + PAD
  const height = Math.max(...columns.map(cardHeight)) + 2 * PAD
  const canvas = createCanvas(width, height, BG)

  for (const [index, col] of columns.entries()) {
    const cx = PAD + index * (cardWidth + PAD)
    const cy = PAD
    fillRect(canvas, cx, cy, cardWidth, cardHeight(col), CARD)
    drawLabel(canvas, col.id, cx + PAD, cy + PAD, INK, 3)
    let y = cy + PAD + LABEL_H
    if (col.desktop) {
      y += PAD
      strokeRect(canvas, cx + PAD, y, col.desktop.width + 2, col.desktop.height + 2, BORDER, 1)
      blit(canvas, col.desktop, cx + PAD + 1, y + 1)
      y += col.desktop.height + 2
    }
    if (col.phone) {
      y += PAD
      strokeRect(canvas, cx + PAD, y, col.phone.width + 2, col.phone.height + 2, BORDER, 1)
      blit(canvas, col.phone, cx + PAD + 1, y + 1)
    }
  }

  await mkdir(outDir, { recursive: true })
  const out = join(outDir, name)
  await writeFile(out, encodePng(canvas))
  return out
}
