import { BinaryBitmap, DataMatrixReader, DecodeHintType, HybridBinarizer, PerspectiveTransform, ResultMetadataType, RGBLuminanceSource } from '#sheet-barcodes'
import jsQR from 'jsqr'
import { bytesFromDigits, checkedPacketBody } from './bytes'
import { CENTER_BLACK_SIDE, CENTER_START, IMAGE_LENGTH_BYTES, MAX_IMAGE_PACKET_BYTES, MAX_SCAN_PIXELS, SHEET_IMAGE_URL, SHEET_LINK_PREFIX, TILE_BYTES, TILE_SLOTS, TILE_STEP } from './format'

type Raster = Pick<ImageData, 'data' | 'width' | 'height'>

function readField(image: Raster, transform: PerspectiveTransform) {
  const chunk = new Uint8Array(TILE_SLOTS.length * TILE_BYTES)
  const reader = new DataMatrixReader(), side = TILE_STEP * 3
  const row = new Float32Array(side * 2), gray = new Uint8ClampedArray(side * side)
  for (const [i, slot] of TILE_SLOTS.entries()) {
    const left = slot % 3 * TILE_STEP, top = Math.floor(slot / 3) * TILE_STEP
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        row[x * 2] = left + (x + 0.5) / 3
        row[x * 2 + 1] = top + (y + 0.5) / 3
      }
      transform.transformPoints(row)
      for (let x = 0; x < side; x++) {
        const sx = Math.floor(row[x * 2]!), sy = Math.floor(row[x * 2 + 1]!)
        if (sx < 0 || sy < 0 || sx >= image.width || sy >= image.height) gray[y * side + x] = 255
        else {
          const k = 4 * (sy * image.width + sx)
          gray[y * side + x] = (image.data[k]! + 2 * image.data[k + 1]! + image.data[k + 2]!) / 4
        }
      }
    }
    const decode = () => {
      const bitmap = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(gray, side, side)))
      try { return reader.decode(bitmap, new Map([[DecodeHintType.PURE_BARCODE, true]])) }
      catch { return reader.decode(bitmap) }
    }
    let result
    try { result = decode() } catch {
      for (let j = 0; j < gray.length; j++) gray[j] = gray[j]! < 128 ? 0 : 255
      result = decode()
    }
    const segments = result.getResultMetadata()?.get(ResultMetadataType.BYTE_SEGMENTS) as Uint8Array[] | undefined
    if (segments?.length !== 1 || segments[0]?.length !== TILE_BYTES) throw new Error('Data Matrix')
    chunk.set(segments[0], i * TILE_BYTES)
  }
  const length = new DataView(chunk.buffer).getUint16(0)
  if (!length || length > MAX_IMAGE_PACKET_BYTES || chunk.subarray(length + IMAGE_LENGTH_BYTES).some(byte => byte !== 0)) throw new Error('Data Matrix')
  const bytes = chunk.slice(IMAGE_LENGTH_BYTES, IMAGE_LENGTH_BYTES + length)
  checkedPacketBody(bytes) // Verify the sheet checksum before accepting an image.
  return bytes
}

/** Locate the standard QR first. Its four corners register all eight tiles even in
 * a rotated photograph. The overview is only for discovery; always read the original pixels. */
export function readSheetImage(image: Raster): Uint8Array {
  const { width, height } = image
  if (!width || !height || width * height > MAX_SCAN_PIXELS || image.data.length !== width * height * 4)
    throw new Error('画像サイズが読み取り範囲を超えています。復元欄を含む範囲に切り抜いてください。')
  let foundField = false
  const extract = (qr: ReturnType<typeof jsQR>, left: number, top: number, stride: number) => {
    if (!qr) return
    if (qr.data.startsWith(SHEET_LINK_PREFIX)) {
      const bytes = bytesFromDigits(qr.data.slice(SHEET_LINK_PREFIX.length))
      checkedPacketBody(bytes)
      return bytes
    }
    if (qr.data !== SHEET_IMAGE_URL || qr.version !== 6) return
    foundField = true
    const { topLeftCorner: tl, topRightCorner: tr, bottomRightCorner: br, bottomLeftCorner: bl } = qr.location
    const m = CENTER_START, end = m + CENTER_BLACK_SIDE
    const transform = PerspectiveTransform.quadrilateralToQuadrilateral(m, m, end, m, end, end, m, end,
      left + tl.x * stride, top + tl.y * stride, left + tr.x * stride, top + tr.y * stride,
      left + br.x * stride, top + br.y * stride, left + bl.x * stride, top + bl.y * stride)
    try { return readField(image, transform) } catch { /* Try a crisp finder pattern below and the native crop next. */ }
  }
  const locate = (left: number, top: number, w: number, h: number, stride: number) => {
    const cols = Math.floor(w / stride), rows = Math.floor(h / stride)
    if (Math.min(cols, rows) < 21) return
    const pixels = new Uint8ClampedArray(cols * rows * 4)
    for (let y = 0; y < rows; y++) {
      const start = ((top + y * stride) * width + left) * 4
      if (stride === 1) pixels.set(image.data.subarray(start, start + cols * 4), y * cols * 4)
      else for (let x = 0; x < cols; x++) {
        const k = start + x * stride * 4, o = (y * cols + x) * 4
        pixels[o] = image.data[k]!; pixels[o + 1] = image.data[k + 1]!; pixels[o + 2] = image.data[k + 2]!; pixels[o + 3] = 255
      }
    }
    const ordinary = extract(jsQR(pixels, cols, rows, { inversionAttempts: 'dontInvert' }), left, top, stride)
    if (ordinary) return ordinary
    // Soft resampling changes jsQR's choice of finder patterns among the data tiles.
    for (let j = 0; j < pixels.length; j += 4) {
      const bit = pixels[j]! + 2 * pixels[j + 1]! + pixels[j + 2]! < 512 ? 0 : 255
      pixels[j] = pixels[j + 1] = pixels[j + 2] = bit
    }
    return extract(jsQR(pixels, cols, rows, { inversionAttempts: 'dontInvert' }), left, top, stride)
  }
  const stride = Math.max(1, Math.ceil(Math.max(width, height) / 1500))
  const whole = locate(0, 0, width, height, stride)
  if (whole) return whole
  const w = Math.min(768, width), h = Math.min(768, height)
  for (let y = 0; y < height; y += 576) {
    for (let x = 0; x < width; x += 576) {
      const packet = locate(Math.min(x, width - w), Math.min(y, height - h), w, h, 1)
      if (packet) return packet
      if (x + w >= width) break
    }
    if (y + h >= height) break
  }
  throw new Error(foundField ? '中央のQRは読めました。周囲8区画をすべて含めて、正面から撮影してください。'
    : 'シートの復元用QRが見つかりません。欄全体が写った画像を選んでください。')
}
