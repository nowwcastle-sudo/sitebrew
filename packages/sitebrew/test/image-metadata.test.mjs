import assert from 'node:assert/strict'
import { copyFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { readMediaAsset } from '../src/core/media.mjs'
import { stripImageMetadata } from '../src/core/image-metadata.mjs'
import { importMediaSlot } from '../src/media/router.mjs'
import { withTemp } from './helpers.mjs'

const photo = (name) => readFileSync(fileURLToPath(new URL('./fixtures/photos/' + name, import.meta.url)))
const SECRETS = ['PhoneMakerXYZ', 'SecretCommentXYZ', 'SecretXmpXYZ', 'SecretTrailerXYZ', 'SecretTextXYZ', 'SecretItxtXYZ']
const leaks = (bytes) => SECRETS.filter((word) => bytes.includes(Buffer.from(word)))
// The rotation tag 0x0112, type SHORT, count 1, value n, as a minimal EXIF block writes it.
const hasRotation = (bytes, n) => bytes.includes(Buffer.from([0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, n]))
const pngChunks = (bytes) => {
  const found = []
  for (let at = 8; at < bytes.length; at += 12 + bytes.readUInt32BE(at)) found.push([bytes.toString('latin1', at + 4, at + 8), bytes.subarray(at + 8, at + 8 + bytes.readUInt32BE(at))])
  return found
}

test('JPEG: location, camera, comment, XMP and trailing data are removed; picture, colour profile and rotation stay', () => {
  const original = photo('gps.jpg')
  assert.deepEqual(leaks(original).sort(), ['PhoneMakerXYZ', 'SecretCommentXYZ', 'SecretTrailerXYZ', 'SecretXmpXYZ'])
  const clean = stripImageMetadata(original)
  assert.deepEqual(leaks(clean), [])
  assert.ok(!clean.includes(Buffer.from('http://ns.adobe.com/xap')))
  assert.ok(clean.includes(Buffer.from('ICC_PROFILE\0')))
  assert.ok(hasRotation(clean, 6))
  const scan = (bytes) => bytes.subarray(bytes.indexOf(Buffer.from([0xff, 0xda])), bytes.lastIndexOf(Buffer.from([0xff, 0xd9])) + 2)
  assert.ok(scan(clean).equals(scan(original)))
  assert.deepEqual(clean.subarray(-2), Buffer.from([0xff, 0xd9]))
  assert.ok(stripImageMetadata(clean).equals(clean), 'a second pass changes nothing')
})

test('JPEG without rotation keeps no EXIF block at all', () => {
  const clean = stripImageMetadata(photo('gps-upright.jpg'))
  assert.deepEqual(leaks(clean), [])
  assert.ok(!clean.includes(Buffer.from('Exif')))
})

test('PNG: text, time and EXIF chunks are removed; image data, colour profile and rotation stay', () => {
  const original = photo('gps.png')
  assert.ok(leaks(original).length >= 3)
  const clean = stripImageMetadata(original)
  assert.deepEqual(leaks(clean), [])
  const types = pngChunks(clean).map(([type]) => type)
  assert.ok(!types.some((type) => ['tEXt', 'zTXt', 'iTXt', 'tIME'].includes(type)))
  assert.ok(types.includes('iCCP') && types.includes('IDAT') && types.at(-1) === 'IEND')
  const image = (bytes) => Buffer.concat(pngChunks(bytes).filter(([type]) => type === 'IDAT').map(([, data]) => data))
  assert.ok(image(clean).equals(image(original)))
  assert.ok(hasRotation(pngChunks(clean).find(([type]) => type === 'eXIf')[1], 3))
  assert.ok(stripImageMetadata(clean).equals(clean))
})

test('WebP: EXIF and XMP chunks are removed, flags and RIFF size are corrected, rotation stays', () => {
  const original = photo('gps.webp')
  assert.ok(leaks(original).length >= 2)
  const clean = stripImageMetadata(original)
  assert.deepEqual(leaks(clean), [])
  assert.equal(clean.readUInt32LE(4), clean.length - 8)
  assert.equal(clean.toString('latin1', 12, 16), 'VP8X')
  assert.equal(clean[20] & 0x04, 0, 'the XMP flag is cleared')
  assert.ok(hasRotation(clean, 8) && (clean[20] & 0x08) !== 0)
  assert.ok(stripImageMetadata(clean).equals(clean))
})

test('files that cannot be parsed are refused, other formats pass through', () => {
  const original = photo('gps.jpg')
  for (const broken of [original.subarray(0, original.length - 30), original.subarray(0, 60), Buffer.from([0xff, 0xd8, 0xff])]) {
    assert.throws(() => stripImageMetadata(broken), { code: 'IMAGE_METADATA_UNREADABLE' })
  }
  assert.throws(() => stripImageMetadata(photo('gps.png').subarray(0, 100)), { code: 'IMAGE_METADATA_UNREADABLE' })
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')
  assert.equal(stripImageMetadata(svg), svg)
})

test('import and compile reads never hand out the owner\'s original bytes', async () => {
  await withTemp((dir) => {
    copyFileSync(fileURLToPath(new URL('./fixtures/photos/gps.jpg', import.meta.url)), join(dir, 'shop.jpg'))
    const ir = { assets: { hero: { id: 'hero', kind: 'image', slotType: 'decorative', source: 'empty', alt: '', sectionIds: [] } } }
    const { filesToWrite, nextIR } = importMediaSlot(ir, dir, { slotId: 'hero', filePath: 'shop.jpg', source: 'user-file', alt: 'shop' })
    const [stored] = Object.values(filesToWrite)
    assert.deepEqual(leaks(stored), [])
    assert.ok(hasRotation(stored, 6))
    assert.equal(nextIR.assets.hero.path, Object.keys(filesToWrite)[0])
    // A photo the owner placed in the project by hand is cleaned when it is compiled or previewed.
    const placed = readMediaAsset({ source: 'user-file', path: 'shop.jpg' }, dir)
    assert.deepEqual(leaks(placed), [])
  })
})
