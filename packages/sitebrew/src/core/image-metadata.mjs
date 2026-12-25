import { crc32 } from 'node:zlib'

// Removes location, camera, date, author and free-text metadata from a JPEG, PNG or WebP before the file
// reaches a public site. A phone photo carries the GPS position of where it was taken; for a home studio
// or a salon that is the owner's address. Pixels, colour profile and picture rotation are kept.
// SVG needs no pass: the media gate already rejects metadata, comments and scripts in SVG.
// Pure function: bytes in, bytes out. A file that cannot be parsed throws, so nothing unchecked is published.

const UNREADABLE = 'The image could not be read to remove its location and camera data. Save it again as a normal JPEG, PNG or WebP.'
const unreadable = () => Object.assign(new Error(UNREADABLE), { code: 'IMAGE_METADATA_UNREADABLE' })

const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex')
// Kept PNG chunks: what draws the picture, its colours and its animation. Everything else is dropped.
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'bKGD',
  'pHYs', 'hIST', 'cICP', 'mDCV', 'cLLI', 'acTL', 'fcTL', 'fdAT'])

// Reads the rotation (1-8) from a TIFF block. Any problem means "not rotated".
function readOrientation(tiff) {
  try {
    const little = tiff.toString('latin1', 0, 2) === 'II'
    if (!little && tiff.toString('latin1', 0, 2) !== 'MM') return 1
    const u16 = (offset) => little ? tiff.readUInt16LE(offset) : tiff.readUInt16BE(offset)
    const u32 = (offset) => little ? tiff.readUInt32LE(offset) : tiff.readUInt32BE(offset)
    const ifd = u32(4), count = u16(ifd)
    for (let index = 0; index < count; index++) {
      const entry = ifd + 2 + index * 12
      if (u16(entry) === 0x0112) {
        const value = u16(entry + 8)
        return value >= 1 && value <= 8 ? value : 1
      }
    }
  } catch { /* fall through */ }
  return 1
}

// A TIFF block holding the rotation and nothing else.
const orientationTiff = (value) => Buffer.from([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1,
  0, value, 0, 0, 0, 0, 0, 0])

function stripJpeg(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw unreadable()
  const kept = []
  let orientation = 1, jfif = -1, position = 2, scanning = false, ended = false
  while (position < bytes.length) {
    if (bytes[position] !== 0xff) {
      if (!scanning) throw unreadable()
      let end = position
      while (end < bytes.length && bytes[end] !== 0xff) end++
      kept.push(bytes.subarray(position, end))
      position = end
      continue
    }
    const marker = bytes[position + 1]
    if (marker === undefined) throw unreadable()
    if (marker === 0xff) { position++; continue }
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      kept.push(bytes.subarray(position, position + 2))
      position += 2
      continue
    }
    if (marker === 0xd9) { kept.push(bytes.subarray(position, position + 2)); ended = true; break }
    if (position + 4 > bytes.length) throw unreadable()
    const length = bytes.readUInt16BE(position + 2), end = position + 2 + length
    if (length < 2 || end > bytes.length) throw unreadable()
    const segment = bytes.subarray(position, end), head = segment.toString('latin1', 4, 18)
    let keep = true
    if (marker >= 0xe0 && marker <= 0xef) {
      if (marker === 0xe1 && head.startsWith('Exif\0\0')) orientation = readOrientation(segment.subarray(10))
      keep = (marker === 0xe0 && head.startsWith('JFIF\0')) || (marker === 0xe2 && head.startsWith('ICC_PROFILE\0')) ||
        (marker === 0xee && head.startsWith('Adobe'))
    } else if (marker === 0xfe) keep = false
    if (keep) {
      if (marker === 0xe0 && jfif < 0) jfif = kept.length
      kept.push(segment)
    }
    if (marker === 0xda) scanning = true
    position = end
  }
  if (!ended || !scanning) throw unreadable()
  if (orientation !== 1) {
    const tiff = orientationTiff(orientation), head = Buffer.alloc(10)
    head.writeUInt16BE(0xffe1, 0)
    head.writeUInt16BE(2 + 6 + tiff.length, 2)
    head.write('Exif\0\0', 4, 'latin1')
    kept.splice(jfif + 1, 0, Buffer.concat([head, tiff]))
  }
  return Buffer.concat([bytes.subarray(0, 2), ...kept])
}

function pngChunk(type, data) {
  const chunk = Buffer.alloc(12 + data.length)
  chunk.writeUInt32BE(data.length, 0)
  chunk.write(type, 4, 'latin1')
  data.copy(chunk, 8)
  chunk.writeUInt32BE(crc32(chunk.subarray(4, 8 + data.length)), 8 + data.length)
  return chunk
}

function stripPng(bytes) {
  if (bytes.length < 20 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE)) throw unreadable()
  const kept = []
  let orientation = 1, firstData = -1, position = 8, ended = false
  while (position + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(position), type = bytes.toString('latin1', position + 4, position + 8)
    const end = position + 12 + length
    if (end > bytes.length || !/^[A-Za-z]{4}$/.test(type)) throw unreadable()
    if (type === 'eXIf') orientation = readOrientation(bytes.subarray(position + 8, position + 8 + length))
    if (PNG_KEEP.has(type)) {
      if (type === 'IDAT' && firstData < 0) firstData = kept.length
      kept.push(bytes.subarray(position, end))
    }
    position = end
    if (type === 'IEND') { ended = true; break }
  }
  if (!ended || firstData < 0) throw unreadable()
  if (orientation !== 1) kept.splice(firstData, 0, pngChunk('eXIf', orientationTiff(orientation)))
  return Buffer.concat([PNG_SIGNATURE, ...kept])
}

function webpChunk(type, data) {
  const chunk = Buffer.alloc(8 + data.length + (data.length & 1))
  chunk.write(type, 0, 'latin1')
  chunk.writeUInt32LE(data.length, 4)
  data.copy(chunk, 8)
  return chunk
}

function stripWebp(bytes) {
  if (bytes.length < 20 || bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WEBP') throw unreadable()
  const total = Math.min(bytes.length, 8 + bytes.readUInt32LE(4))
  const chunks = []
  let orientation = 1, extended = false, position = 12
  while (position + 8 <= total) {
    const type = bytes.toString('latin1', position, position + 4), size = bytes.readUInt32LE(position + 4)
    const dataEnd = position + 8 + size
    if (dataEnd > total) throw unreadable()
    const data = bytes.subarray(position + 8, dataEnd)
    if (type === 'EXIF') {
      const tiff = data.toString('latin1', 0, 6) === 'Exif\0\0' ? data.subarray(6) : data
      orientation = readOrientation(tiff)
    } else if (type !== 'XMP ') {
      if (type === 'VP8X') {
        if (size < 10) throw unreadable()
        extended = true
        const flagged = Buffer.from(data)
        flagged[0] &= ~(0x08 | 0x04)
        chunks.push(webpChunk(type, flagged))
      } else chunks.push(webpChunk(type, data))
    }
    position = dataEnd + (size & 1)
  }
  if (!chunks.length) throw unreadable()
  if (orientation !== 1 && extended) {
    chunks[0][8] |= 0x08
    chunks.push(webpChunk('EXIF', orientationTiff(orientation)))
  }
  const body = Buffer.concat(chunks), head = Buffer.alloc(12)
  head.write('RIFF', 0, 'latin1')
  head.writeUInt32LE(4 + body.length, 4)
  head.write('WEBP', 8, 'latin1')
  return Buffer.concat([head, body])
}

export function stripImageMetadata(bytes) {
  if (!Buffer.isBuffer(bytes)) bytes = Buffer.from(bytes)
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return stripJpeg(bytes)
  if (bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return stripPng(bytes)
  if (bytes.length >= 12 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return stripWebp(bytes)
  return bytes
}
