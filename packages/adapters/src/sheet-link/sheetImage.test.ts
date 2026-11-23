import { describe, expect, it } from 'vitest'
import { createProjectFromTemplate, createSheetPages, standardA3SheetTemplate as template } from '@xsheet-remap/core'
import { bytesFromDigits, checksum, digitsFromBytes, MAX_LINK_BYTES } from './bytes'
import { MAX_IMAGE_PACKET_BYTES, SHEET_IMAGE_SIDE } from './format'
import { sheetImageRuns } from './image-symbol'
import { collectLinkSheet, selectLinkPage } from './model'
import { encodeSheetPacket } from './packet'
import { readSheetImage } from './read-image'
import { openImageSheetPackets, openSheetLink } from './restore'

function raster(packet: Uint8Array, rotate = false, scale = 1) {
  const side = SHEET_IMAGE_SIDE * scale
  const data = new Uint8ClampedArray(side * side * 4).fill(255)
  for (const run of sheetImageRuns(packet)) for (let y = run.y * scale; y < (run.y + 1) * scale; y++) {
    for (let x = run.x * scale; x < (run.x + run.width) * scale; x++) {
      const at = 4 * (rotate ? x * side + side - 1 - y : y * side + x)
      data.fill(0, at, at + 3)
    }
  }
  return { data, width: side, height: side }
}

describe('printed sheet image recovery', () => {
  it('reads all 5550 bytes at one pixel per module and after a quarter turn; rejects damaged or oversized fields', () => {
    const bytes = new Uint8Array(MAX_IMAGE_PACKET_BYTES)
    bytes[0] = 0x10
    let seed = 13567
    for (let i = 1; i < bytes.length - 2; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      bytes[i] = seed >>> 24
    }
    new DataView(bytes.buffer).setUint16(bytes.length - 2, checksum(bytes.subarray(1, -2)))
    const native = raster(bytes)
    expect(readSheetImage(native)).toEqual(bytes)
    expect(readSheetImage(raster(bytes, true, 2))).toEqual(bytes)
    for (let y = 0; y < 100; y++) native.data.fill(255, y * 300 * 4, (y * 300 + 100) * 4)
    expect(() => readSheetImage(native)).toThrow(/中央のQR/)
    expect(() => sheetImageRuns(new Uint8Array(MAX_IMAGE_PACKET_BYTES + 1))).toThrow()
    expect(() => bytesFromDigits(digitsFromBytes(bytes))).toThrow()
  })

  it('combines an expanded page and an ordinary QR in either order, and rejects a batch containing a different cut', () => {
    const project = createProjectFromTemplate(template)
    project.logicalSheet.durationFrames = 288
    const text = Array.from({ length: 1800 }, (_, i) => String.fromCharCode(0x3400 + i * 7331 % 20011)).join('')
    project.timedRangeCues = [ { cueId: '1', role: 'sound', laneId: 's', label: '甲', text, frameStart: 151, frameEnd: 178 } ]
    const pages = createSheetPages(template, 288, project.logicalSheet.frameOrigin)
    const source = collectLinkSheet(project, template, 'demo')
    const [small, large] = pages.map(page => encodeSheetPacket(selectLinkPage(source, page, pages.length, false))!)
    expect(large!.length).toBeGreaterThan(MAX_LINK_BYTES)
    const packed = readSheetImage(raster(large!))
    expect(openImageSheetPackets([packed, small!]).message).toContain('全2ページを復元')
    for (const imageFirst of [false, true]) {
      const data = new Map<string, string>()
      const cache = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value) } }
      const ordinary = () => openSheetLink('#s=' + digitsFromBytes(small!), cache)
      const expanded = () => openImageSheetPackets([packed], cache)
      expect((imageFirst ? expanded() : ordinary()).message).toContain('全2ページ中1ページ')
      const result = imageFirst ? ordinary() : expanded()
      expect(result.message).toContain('全2ページを復元')
      expect(result.workspace!.project.timedRangeCues[0]?.text).toBe(text)
    }
    const other = collectLinkSheet({ ...project, cut: { ...project.cut, title: '別のカット' } }, template, 'demo')
    const mixed = encodeSheetPacket(selectLinkPage(other, pages[0]!, pages.length, false))!
    const stored = new Map<string, string>()
    expect(() => openImageSheetPackets([packed, mixed], { getItem: () => null, setItem: (k, v) => { stored.set(k, v) } })).toThrow(/混在/)
    expect(stored.size).toBe(0)
  })
})
