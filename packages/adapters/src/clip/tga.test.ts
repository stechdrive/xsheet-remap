import { describe, expect, it } from 'vitest'
import { decodeTga } from './tga'

function tga(type: number, depth: number, descriptor: number, payload: number[], width = 2, height = 1) {
  const bytes = new Uint8Array(18 + payload.length), header = new DataView(bytes.buffer)
  bytes[2] = type
  header.setUint16(12, width, true); header.setUint16(14, height, true)
  bytes[16] = depth; bytes[17] = descriptor
  bytes.set(payload, 18)
  return bytes
}

describe('TGA registration pixels', () => {
  it.each([[0, [3, 4, 1, 2]], [16, [4, 3, 2, 1]], [32, [1, 2, 3, 4]], [48, [2, 1, 4, 3]]] as const)(
    'reads 24-bit BGR with origin %s and skips the image ID', (descriptor, order) => {
      const bytes = tga(2, 24, descriptor, [74, 80, 0, 20, 1, 0, 20, 2, 0, 20, 3, 0, 20, 4], 2, 2)
      bytes[0] = 2
      const image = decodeTga(bytes)
      expect([image.width, image.height]).toEqual([2, 2])
      expect([...image.data]).toEqual(order.flatMap(red => [red, 20, 0, 255]))
    })

  it('expands mixed RLE packets, preserving straight alpha and treating padding as opaque', () => {
    const bytes = tga(10, 32, 40, [0x81, 255, 255, 255, 100, 0x00, 253, 254, 255, 7], 3)
    expect([...decodeTga(bytes).data]).toEqual([255, 255, 255, 100, 255, 255, 255, 100, 255, 254, 253, 7])
    bytes[17] = 32
    expect([...decodeTga(bytes).data]).toEqual([255, 255, 255, 255, 255, 255, 255, 255, 255, 254, 253, 255])
  })

  it('reads indexed RLE with a nonzero palette origin, 16-bit BGR5551, and grayscale with alpha', () => {
    const indexed = tga(9, 8, 32, [0, 0, 255, 255, 0, 0, 1, 6, 5])
    indexed[1] = 1; indexed[3] = 5; indexed[5] = 2; indexed[7] = 24
    expect([...decodeTga(indexed).data]).toEqual([0, 0, 255, 255, 255, 0, 0, 255])
    expect([...decodeTga(tga(2, 16, 33, [0xff, 0xff, 0x1f, 0])).data]).toEqual([255, 255, 255, 255, 0, 0, 255, 0])
    expect([...decodeTga(tga(11, 16, 40, [0x81, 241, 35])).data]).toEqual([241, 241, 241, 35, 241, 241, 241, 35])
  })

  it('honors the TGA 2.0 alpha type and excludes the extension from the image payload', () => {
    const original = tga(2, 32, 40, [64, 32, 16, 64], 1)
    const extended = new Uint8Array(original.length + 495 + 26), view = new DataView(extended.buffer)
    extended.set(original)
    view.setUint16(original.length, 495, true)
    view.setUint32(original.length + 495, original.length, true)
    extended.set(new TextEncoder().encode('TRUEVISION-XFILE.\0'), extended.length - 18)
    extended[original.length + 494] = 4
    expect([...decodeTga(extended).data]).toEqual([64, 128, 255, 64])
    extended[original.length + 494] = 1
    expect([...decodeTga(extended).data]).toEqual([16, 32, 64, 255])
    extended[12] = 2
    expect(() => decodeTga(extended)).toThrow(/不正/)
  })

  it('rejects unsupported, oversized, truncated and out-of-range data before registration', () => {
    expect(() => decodeTga(tga(2, 24, 0, [], 65535, 65535))).toThrow(/大きすぎ/)
    expect(() => decodeTga(tga(2, 24, 0, [0, 0, 0, 0, 0, 0]), 1)).toThrow(/大きすぎ/)
    expect(() => decodeTga(tga(2, 24, 0, [1, 2]))).toThrow(/不正/)
    expect(() => decodeTga(tga(10, 24, 0, [0x82, 0, 0, 0]))).toThrow(/不正/)
    expect(() => decodeTga(tga(10, 24, 0, [1, 0, 0, 0]))).toThrow(/不正/)
    expect(() => decodeTga(tga(2, 12, 0, []))).toThrow(/対応/)
    const indexed = tga(1, 8, 0, [0, 0, 0, 0, 1])
    indexed[1] = 1; indexed[5] = 1; indexed[7] = 24
    expect(() => decodeTga(indexed)).toThrow(/不正/)
  })
})
