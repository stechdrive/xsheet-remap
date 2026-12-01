import type { Pixels } from './raster'

const footerSignature = new TextEncoder().encode('TRUEVISION-XFILE.\0')
const colorDepths = [15, 16, 24, 32]

function invalid(): never { throw new Error('TGAの画像データが不正か、途中で切れています。') }

/** Read the TGA 2.0 alpha declaration and keep footer/extension bytes out of the raster. */
function tgaLayout(bytes: Uint8Array, view: DataView) {
  const footer = bytes.length - 26
  let end = bytes.length, alphaType: number | undefined
  if (footer >= 18 && footerSignature.every((byte, i) => bytes[footer + 8 + i] === byte)) {
    end = footer
    const extension = view.getUint32(footer, true), developer = view.getUint32(footer + 4, true)
    if (extension) {
      if (extension < 18 || extension + 495 > footer || view.getUint16(extension, true) < 495) invalid()
      alphaType = bytes[extension + 494]
      end = extension
      for (const field of [482, 486, 490]) {
        const offset = view.getUint32(extension + field, true)
        if (offset) end = Math.min(end, offset)
      }
    }
    if (developer) end = Math.min(end, developer)
  }
  return { end, alphaType }
}

/** Decode raw or RLE true-color, grayscale and color-mapped TGA into top-left, straight RGBA. */
export function decodeTga(bytes: Uint8Array, maxPixels = 100_000_000): Pixels {
  if (bytes.length < 18) invalid()
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const type = bytes[2], rle = type >= 9 && type <= 11, kind = rle ? type - 8 : type
  const mapped = kind === 1, gray = kind === 3
  const mapType = bytes[1], mapStart = view.getUint16(3, true), mapLength = view.getUint16(5, true), mapDepth = bytes[7]
  const width = view.getUint16(12, true), height = view.getUint16(14, true), depth = bytes[16], descriptor = bytes[17]
  if (![1, 2, 3].includes(kind) || descriptor & 0xc0 || !((mapped || gray) ? [8, 16] : colorDepths).includes(depth))
    throw new Error('このTGAの画像形式には対応していません。')
  if (mapType > 1 || (mapped && !mapType) || (mapType && (!mapLength || !colorDepths.includes(mapDepth)))) invalid()
  const count = width * height
  if (!count) invalid()
  if (count > maxPixels) throw new Error('TGAの画像の展開サイズが大きすぎます。')

  const { end, alphaType } = tgaLayout(bytes, view)
  const hasAlpha = alphaType === undefined ? (descriptor & 15) !== 0 : alphaType >= 2
  const colorDepth = mapped ? mapDepth : depth
  const pixelBytes = Math.ceil(depth / 8), mapBytes = Math.ceil(mapDepth / 8)
  const palette = 18 + bytes[0]
  let cursor = palette + (mapType ? mapLength * mapBytes : 0)
  // Check even the smallest possible RLE before allocating the output.
  if (cursor + (rle ? Math.ceil(count / 128) * (pixelBytes + 1) : count * pixelBytes) > end) invalid()
  const data = new Uint8Array(count * 4)
  const flipX = Boolean(descriptor & 0x10), topDown = Boolean(descriptor & 0x20)
  let written = 0
  while (written < count) {
    if (cursor >= end) invalid()
    const packet = rle ? bytes[cursor++] : 0
    const length = rle ? (packet & 0x7f) + 1 : count
    const repeat = Boolean(packet & 0x80)
    if (written + length > count || cursor + (repeat ? 1 : length) * pixelBytes > end) invalid()
    for (let i = 0; i < length; i++, written++) {
      let src = cursor + (repeat ? 0 : i * pixelBytes)
      if (mapped) {
        const index = (depth === 8 ? bytes[src] : view.getUint16(src, true)) - mapStart
        if (index < 0 || index >= mapLength) invalid()
        src = palette + index * mapBytes
      }
      const x = written % width, y = Math.floor(written / width)
      const dest = ((topDown ? y : height - 1 - y) * width + (flipX ? width - 1 - x : x)) * 4
      let r: number, g: number, b: number, a = 255
      if (gray) {
        r = g = b = bytes[src]
        if (depth === 16 && hasAlpha) a = bytes[src + 1]
      } else if (colorDepth <= 16) {
        const color = view.getUint16(src, true)
        r = Math.round(((color >> 10) & 31) * 255 / 31)
        g = Math.round(((color >> 5) & 31) * 255 / 31)
        b = Math.round((color & 31) * 255 / 31)
        if (colorDepth === 16 && hasAlpha) a = color & 0x8000 ? 255 : 0
      } else {
        r = bytes[src + 2]; g = bytes[src + 1]; b = bytes[src]
        if (colorDepth === 32 && hasAlpha) a = bytes[src + 3]
      }
      if (alphaType === 4 && a > 0 && a < 255) {
        r = Math.min(255, Math.round(r * 255 / a))
        g = Math.min(255, Math.round(g * 255 / a))
        b = Math.min(255, Math.round(b * 255 / a))
      }
      data[dest] = r; data[dest + 1] = g; data[dest + 2] = b; data[dest + 3] = a
    }
    cursor += (repeat ? 1 : length) * pixelBytes
  }
  return { width, height, channels: 4, data }
}
