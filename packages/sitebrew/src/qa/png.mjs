// Pure Node.js PNG decoder, encoder, resizer, compositor, and pixel-band comparator using built-in node:zlib.
import { crc32, deflateSync, inflateSync } from 'node:zlib'

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const MAX_PNG_DIM = 16384
const MAX_PNG_PIXELS = 67_108_864

function assertPositiveDims(width, height, caller = 'PNG') {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width <= 0 || height <= 0 || width > MAX_PNG_DIM || height > MAX_PNG_DIM ||
      width * height > MAX_PNG_PIXELS) {
    throw new RangeError(`${caller}: invalid dimensions ${width}x${height}`)
  }
}

const paeth = (a, b, c) => {
  const p = a + b - c
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  return pb <= pc ? b : c
}

export function decodePng(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
  if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG)) throw new Error('Invalid PNG signature')
  let width = 0, height = 0, bitDepth = 0, colorType = 0
  let seenIhdr = false, chunkIndex = 0
  let palette = null, trns = null
  const idat = []
  let offset = 8
  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset)
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii')
    const start = offset + 8
    const end = start + length
    if (end + 4 > buf.length) throw new Error('Truncated PNG chunk')
    const chunk = buf.subarray(start, end)
    offset = end + 4
    if (chunkIndex === 0 && type !== 'IHDR') throw new Error('Invalid PNG: IHDR must be first chunk')
    chunkIndex++
    if (type === 'IHDR') {
      if (seenIhdr) throw new Error('Invalid PNG: duplicate IHDR')
      if (chunk.length !== 13) throw new Error(`Invalid PNG IHDR length=${chunk.length}`)
      seenIhdr = true
      width = chunk.readUInt32BE(0)
      height = chunk.readUInt32BE(4)
      assertPositiveDims(width, height, 'decodePng')
      bitDepth = chunk[8]
      colorType = chunk[9]
      if (bitDepth !== 8 || chunk[10] !== 0 || chunk[11] !== 0 || chunk[12] !== 0) {
        throw new Error(`Unsupported PNG format: depth=${bitDepth} comp=${chunk[10]} filter=${chunk[11]} interlace=${chunk[12]}`)
      }
    } else if (type === 'PLTE') {
      palette = chunk
    } else if (type === 'tRNS') {
      trns = chunk
    } else if (type === 'IDAT') {
      idat.push(chunk)
    } else if (type === 'IEND') {
      break
    }
  }
  if (!seenIhdr) throw new Error('Invalid PNG: missing IHDR')
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : colorType === 0 || colorType === 3 ? 1 : 0
  if (!bpp) throw new Error(`Unsupported PNG colorType=${colorType}`)
  if (!idat.length) throw new Error('Invalid PNG: missing IDAT')
  const stride = width * bpp
  const expectedBytes = height * (1 + stride)
  const raw = inflateSync(Buffer.concat(idat), { maxOutputLength: expectedBytes })
  if (raw.length !== expectedBytes) throw new Error(`Invalid PNG image data length: expected ${expectedBytes}, got ${raw.length}`)
  const unfiltered = new Uint8Array(height * stride)
  for (let y = 0; y < height; y++) {
    const rowIn = y * (1 + stride)
    const filter = raw[rowIn]
    const rowOut = y * stride
    const prevRow = (y - 1) * stride
    for (let i = 0; i < stride; i++) {
      const x = raw[rowIn + 1 + i]
      const a = i >= bpp ? unfiltered[rowOut + i - bpp] : 0
      const b = y > 0 ? unfiltered[prevRow + i] : 0
      const c = y > 0 && i >= bpp ? unfiltered[prevRow + i - bpp] : 0
      if (filter === 0) unfiltered[rowOut + i] = x
      else if (filter === 1) unfiltered[rowOut + i] = (x + a) & 0xff
      else if (filter === 2) unfiltered[rowOut + i] = (x + b) & 0xff
      else if (filter === 3) unfiltered[rowOut + i] = (x + ((a + b) >> 1)) & 0xff
      else if (filter === 4) unfiltered[rowOut + i] = (x + paeth(a, b, c)) & 0xff
      else throw new Error(`Unsupported PNG filter=${filter}`)
    }
  }
  if (colorType === 6) return { width, height, data: unfiltered }
  const rgba = new Uint8Array(width * height * 4)
  for (let i = 0, n = width * height; i < n; i++) {
    const dst = i * 4
    if (colorType === 2) {
      const src = i * 3
      rgba[dst] = unfiltered[src]; rgba[dst + 1] = unfiltered[src + 1]; rgba[dst + 2] = unfiltered[src + 2]; rgba[dst + 3] = 255
    } else if (colorType === 0) {
      const v = unfiltered[i]
      rgba[dst] = v; rgba[dst + 1] = v; rgba[dst + 2] = v; rgba[dst + 3] = 255
    } else if (colorType === 4) {
      const src = i * 2
      const v = unfiltered[src]
      rgba[dst] = v; rgba[dst + 1] = v; rgba[dst + 2] = v; rgba[dst + 3] = unfiltered[src + 1]
    } else if (colorType === 3) {
      const idx = unfiltered[i]
      const p = idx * 3
      rgba[dst] = palette?.[p] ?? 0
      rgba[dst + 1] = palette?.[p + 1] ?? 0
      rgba[dst + 2] = palette?.[p + 2] ?? 0
      rgba[dst + 3] = trns && idx < trns.length ? trns[idx] : 255
    }
  }
  return { width, height, data: rgba }
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii')
  const lenBuf = Buffer.allocUnsafe(4)
  lenBuf.writeUInt32BE(data.length, 0)
  const body = Buffer.concat([typeBuf, data])
  const crcBuf = Buffer.allocUnsafe(4)
  crcBuf.writeUInt32BE(crc32(body) >>> 0, 0)
  return Buffer.concat([lenBuf, body, crcBuf])
}

export function encodePng({ width, height, data }) {
  assertPositiveDims(width, height, 'encodePng')
  const stride = width * 4
  if (!data || data.length < height * stride) throw new RangeError('encodePng: insufficient pixel buffer')
  const raw = Buffer.allocUnsafe(height * (1 + stride))
  for (let y = 0; y < height; y++) {
    const out = y * (1 + stride)
    const src = y * stride
    raw[out] = 1
    for (let i = 0; i < stride; i++) {
      const left = i >= 4 ? data[src + i - 4] : 0
      raw[out + 1 + i] = (data[src + i] - left) & 0xff
    }
  }
  const ihdr = Buffer.allocUnsafe(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  return Buffer.concat([
    PNG_SIG,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 6 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

export function resizeRgba(src, targetWidth, targetHeight) {
  assertPositiveDims(src?.width, src?.height, 'resizeRgba')
  assertPositiveDims(targetWidth, targetHeight, 'resizeRgba')
  const dst = new Uint8Array(targetWidth * targetHeight * 4)
  const sx = src.width / targetWidth
  const sy = src.height / targetHeight
  for (let y = 0; y < targetHeight; y++) {
    const y0 = Math.floor(y * sy)
    const y1 = Math.min(src.height, Math.max(y0 + 1, Math.ceil((y + 1) * sy)))
    for (let x = 0; x < targetWidth; x++) {
      const x0 = Math.floor(x * sx)
      const x1 = Math.min(src.width, Math.max(x0 + 1, Math.ceil((x + 1) * sx)))
      let r = 0, g = 0, b = 0, a = 0, count = 0
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * src.width + xx) * 4
          r += src.data[i]; g += src.data[i + 1]; b += src.data[i + 2]; a += src.data[i + 3]
          count++
        }
      }
      const out = (y * targetWidth + x) * 4
      dst[out] = Math.round(r / count)
      dst[out + 1] = Math.round(g / count)
      dst[out + 2] = Math.round(b / count)
      dst[out + 3] = Math.round(a / count)
    }
  }
  return { width: targetWidth, height: targetHeight, data: dst }
}

export function createCanvas(width, height, [r, g, b, a = 255]) {
  assertPositiveDims(width, height, 'createCanvas')
  const data = new Uint8Array(width * height * 4)
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a
  }
  return { width, height, data }
}

export function fillRect(canvas, x, y, w, h, [r, g, b, a = 255]) {
  const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y))
  const x1 = Math.min(canvas.width, Math.round(x + w)), y1 = Math.min(canvas.height, Math.round(y + h))
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) {
      const i = (yy * canvas.width + xx) * 4
      canvas.data[i] = r; canvas.data[i + 1] = g; canvas.data[i + 2] = b; canvas.data[i + 3] = a
    }
  }
}

export function strokeRect(canvas, x, y, w, h, rgba, thickness = 1) {
  fillRect(canvas, x, y, w, thickness, rgba)
  fillRect(canvas, x, y + h - thickness, w, thickness, rgba)
  fillRect(canvas, x, y, thickness, h, rgba)
  fillRect(canvas, x + w - thickness, y, thickness, h, rgba)
}

export function blit(canvas, src, dx, dy) {
  const ox = Math.round(dx), oy = Math.round(dy)
  for (let y = 0; y < src.height; y++) {
    const ty = oy + y
    if (ty < 0 || ty >= canvas.height) continue
    for (let x = 0; x < src.width; x++) {
      const tx = ox + x
      if (tx < 0 || tx >= canvas.width) continue
      const si = (y * src.width + x) * 4
      const di = (ty * canvas.width + tx) * 4
      canvas.data[di] = src.data[si]
      canvas.data[di + 1] = src.data[si + 1]
      canvas.data[di + 2] = src.data[si + 2]
      canvas.data[di + 3] = src.data[si + 3]
    }
  }
}

const FONT_5X7 = {
  a: [0b01110, 0b00001, 0b01111, 0b10001, 0b01111],
  b: [0b10000, 0b10000, 0b11110, 0b10001, 0b11110],
  c: [0b01111, 0b10000, 0b10000, 0b10000, 0b01111],
  d: [0b00001, 0b00001, 0b01111, 0b10001, 0b01111],
  e: [0b01110, 0b10001, 0b11111, 0b10000, 0b01111],
  f: [0b00110, 0b01000, 0b11110, 0b01000, 0b01000],
  '0': [0b01110, 0b10011, 0b10101, 0b11001, 0b01110],
  '1': [0b00100, 0b01100, 0b00100, 0b00100, 0b01110],
  '2': [0b01110, 0b10001, 0b00110, 0b01000, 0b11111],
  '3': [0b11110, 0b00001, 0b01110, 0b00001, 0b11110],
  '-': [0b00000, 0b00000, 0b11111, 0b00000, 0b00000],
  ' ': [0b00000, 0b00000, 0b00000, 0b00000, 0b00000],
}

export function drawLabel(canvas, text, x, y, rgba, scale = 3) {
  let cx = x
  for (const ch of String(text).toLowerCase()) {
    const rows = FONT_5X7[ch] ?? FONT_5X7[' ']
    for (let ry = 0; ry < rows.length; ry++) {
      for (let rx = 0; rx < 5; rx++) {
        if ((rows[ry] >> (4 - rx)) & 1) fillRect(canvas, cx + rx * scale, y + ry * scale, scale, scale, rgba)
      }
    }
    cx += 6 * scale
  }
}

export function diffRgbaBands(a, b, bands = 12) {
  const w = Math.min(a.width, b.width)
  const h = Math.min(a.height, b.height)
  const result = []
  for (let k = 0; k < bands; k++) {
    const yStart = Math.floor((k * h) / bands)
    const yEnd = Math.floor(((k + 1) * h) / bands)
    if (yStart >= yEnd) continue
    let n = 0, d = 0
    for (let y = yStart; y < yEnd; y++) {
      for (let x = 0; x < w; x += 2) {
        const ia = (y * a.width + x) * 4
        const ib = (y * b.width + x) * 4
        n++
        if (Math.abs(a.data[ia] - b.data[ib]) + Math.abs(a.data[ia + 1] - b.data[ib + 1]) + Math.abs(a.data[ia + 2] - b.data[ib + 2]) > 60) d++
      }
    }
    if (n > 0) result.push(d / n)
  }
  const diff = result.length ? result.reduce((sum, v) => sum + v, 0) / result.length : 0
  return { diff, bands: result }
}
