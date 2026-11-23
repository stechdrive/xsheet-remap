import { crc32 } from 'celcodec/binary'

/** Set physical resolution on canvas-encoded sheet images without re-encoding pixels. */
export function sheetRasterDensity(bytes: Uint8Array, format: 'png' | 'jpg', dpi: number): Uint8Array {
  return format === 'png' ? setPngDensity(bytes, dpi) : setJpegDensity(bytes, dpi)
}

function insertBytes(bytes: Uint8Array, offset: number, extra: Uint8Array): Uint8Array {
  const result = new Uint8Array(bytes.length + extra.length)
  result.set(bytes.subarray(0, offset))
  result.set(extra, offset)
  result.set(bytes.subarray(offset), offset + extra.length)
  return result
}

function setPngDensity(bytes: Uint8Array, dpi: number): Uint8Array {
  const physical = new Uint8Array(21)
  const chunk = new DataView(physical.buffer)
  chunk.setUint32(0, 9) // pHYs data length
  chunk.setUint32(4, 0x70485973) // pHYs
  const pixelsPerMetre = Math.round(dpi / 0.0254)
  chunk.setUint32(8, pixelsPerMetre)
  chunk.setUint32(12, pixelsPerMetre)
  physical[16] = 1 // metres
  chunk.setUint32(17, crc32(physical.subarray(4, 17)))

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = view.getUint32(offset)
    const type = view.getUint32(offset + 4)
    if (type === 0x70485973 && length === 9) {
      bytes.set(physical, offset)
      return bytes
    }
    if (type === 0x49444154) break // IDAT
    offset += length + 12
  }
  return insertBytes(bytes, 33, physical) // immediately after IHDR
}

function setJpegDensity(bytes: Uint8Array, dpi: number): Uint8Array {
  const density = Math.max(1, Math.min(65535, Math.round(dpi)))
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let offset = 2; offset + 18 <= bytes.length && bytes[offset] === 0xff;) {
    const marker = bytes[offset + 1]
    if (marker === 0xda || marker === 0xd9) break // scan data or end of image
    const length = view.getUint16(offset + 2)
    if (length < 2 || offset + 2 + length > bytes.length) break
    if (marker === 0xe0 && length >= 16 && String.fromCharCode(...bytes.subarray(offset + 4, offset + 9)) === 'JFIF\0') {
      bytes[offset + 11] = 1 // dots per inch
      view.setUint16(offset + 12, density)
      view.setUint16(offset + 14, density)
      return bytes
    }
    offset += length + 2
  }
  const jfif = Uint8Array.of(0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0)
  const header = new DataView(jfif.buffer)
  header.setUint16(12, density)
  header.setUint16(14, density)
  return insertBytes(bytes, 2, jfif)
}
