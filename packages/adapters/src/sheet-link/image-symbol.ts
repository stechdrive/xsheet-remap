import { DataMatrixDefaultPlacement, DataMatrixSymbolInfo, GenericGF, ReedSolomonEncoder } from '#sheet-barcodes'
import qrcode from 'qrcode-generator'
import { invalid } from './bytes'

import { CENTER_BLACK_SIDE, CENTER_START, IMAGE_LENGTH_BYTES, MAX_IMAGE_PACKET_BYTES, SHEET_IMAGE_URL, TILE_BYTES, TILE_SIDE, TILE_STEP, TILE_SLOTS } from './format'
type Run = { x: number; y: number; width: number }

const center = qrcode(6, 'M')
center.addData(SHEET_IMAGE_URL, 'Byte')
center.make()
const symbol = DataMatrixSymbolInfo.lookup(TILE_BYTES + 2)
const parity = new ReedSolomonEncoder(GenericGF.DATA_MATRIX_FIELD_256)

// Fixed-length ECC200 Base256: a zero length uses the rest of the symbol.
// Randomization positions are one-based and include the initial latch.
function tileModules(bytes: Uint8Array) {
  const words = [231]
  for (let i = -1; i < bytes.length; i++) {
    const randomizer = (149 * (i + 3)) % 255 + 1
    words.push(((i < 0 ? 0 : bytes[i]!) + randomizer) & 255)
  }
  const code = Uint8Array.from({ length: symbol.getCodewordCount() }, (_, i) => words[i] ?? 0)
  const blocks = symbol.getInterleavedBlockCount()
  for (let block = 0; block < blocks; block++) {
    const dataLength = symbol.getDataLengthForInterleavedBlock(block + 1)
    const errors = symbol.getErrorLengthForInterleavedBlock(block + 1)
    const part = new Int32Array(dataLength + errors)
    for (let i = 0; i < dataLength; i++) part[i] = code[block + blocks * i]!
    parity.encode(part, errors)
    for (let i = 0; i < errors; i++) code[words.length + block + blocks * i] = part[dataLength + i]!
  }
  const placement = new DataMatrixDefaultPlacement(String.fromCharCode(...code), symbol.getSymbolDataWidth(), symbol.getSymbolDataHeight())
  placement.place()
  const region = symbol.matrixWidth + 2
  return (x: number, y: number) => {
    const col = x % region, row = y % region
    if (row === 0) return x % 2 === 0
    if (col === 0 || row === region - 1) return true
    if (col === region - 1) return row % 2 === 1
    return placement.getBit(x - 1 - 2 * Math.floor(x / region), y - 1 - 2 * Math.floor(y / region))
  }
}

const cache = new WeakMap<Uint8Array, Run[]>()
export function sheetImageRuns(packed: Uint8Array): Run[] {
  const cached = cache.get(packed)
  if (cached) return cached
  if (!packed.length || packed.length > MAX_IMAGE_PACKET_BYTES) return invalid()
  const data = new Uint8Array(TILE_BYTES * TILE_SLOTS.length)
  new DataView(data.buffer).setUint16(0, packed.length)
  data.set(packed, IMAGE_LENGTH_BYTES)
  const runs: Run[] = []
  const rows = (left: number, top: number, side: number, black: (x: number, y: number) => boolean) => {
    for (let y = 0; y < side; y++) for (let x = 0; x < side;) {
      if (!black(x, y)) { x++; continue }
      const start = x++
      while (x < side && black(x, y)) x++
      runs.push({ x: left + start, y: top + y, width: x - start })
    }
  }
  rows(CENTER_START, CENTER_START, CENTER_BLACK_SIDE, (x, y) => center.isDark(y >> 1, x >> 1))
  TILE_SLOTS.forEach((slot, i) => {
    rows(slot % 3 * TILE_STEP + 2, Math.floor(slot / 3) * TILE_STEP + 2, TILE_SIDE,
      tileModules(data.subarray(i * TILE_BYTES, (i + 1) * TILE_BYTES)))
  })
  cache.set(packed, runs)
  return runs
}
