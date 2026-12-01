import assert from 'node:assert/strict'
import { crc32, inflateSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { referencePng } from '../e2e/clip-image-fixtures'
import { readRaster } from '../e2e/raster'
import redPixel from '../e2e/red-pixel.json' with { type: 'json' }

// A tolerant decoder can display damaged PNGs. Check the recorded test inputs
// before using their colors as expectations in another runtime.
function verifyPngChunks(bytes: Buffer) {
  const data: Buffer[] = []
  assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10])
  for (let start = 8; start < bytes.length;) {
    const end = start + 8 + bytes.readUInt32BE(start)
    const type = bytes.toString('ascii', start + 4, start + 8)
    assert.equal(crc32(bytes.subarray(start + 4, end)), bytes.readUInt32BE(end), `${type} CRC`)
    if (type === 'IDAT') data.push(bytes.subarray(start + 8, end))
    if (type === 'IEND') {
      assert.equal(end + 4, bytes.length)
      return inflateSync(Buffer.concat(data))
    }
    start = end + 4
  }
  throw new Error('Missing PNG end chunk')
}

it.each([
  { fileName: 'red pixel', bytes: Buffer.from(redPixel.base64, 'base64'), width: 1, height: 1, colors: [[255, 0, 0, 255]] },
  referencePng,
])('validates the PNG stream and every reference pixel in $fileName', async ({ bytes, width, height, colors }) => {
  expect(verifyPngChunks(bytes)).toHaveLength(height * (1 + width * 4))
  const raster = await readRaster(bytes)
  expect([raster.width, raster.height]).toEqual([width, height])
  expect([...raster.data]).toEqual(colors.flat())
})

it('rejects the damaged red fixture previously decoded differently by WebView2 and CanvasKit', () => {
  const damaged = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64')
  expect(() => verifyPngChunks(damaged)).toThrow('IDAT CRC')
})
