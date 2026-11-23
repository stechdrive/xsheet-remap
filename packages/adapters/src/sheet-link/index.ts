import qrcode from 'qrcode-generator'
import type { CutProject, SheetPage, SheetTemplate } from '@xsheet-remap/core'
import { collectLinkSheet, selectLinkPage, type LinkSheet, type SheetLinkPage } from './model'
import { encodeSheetPacket, SHEET_LINK_PREFIX } from './packet'
import { digitsFromBytes, MAX_LINK_BYTES } from './bytes'
import { MAX_IMAGE_PACKET_BYTES } from './format'
import { fullCueMasks, limitLinkPage, omittedItemNames, reducedCueMasks } from './retention'

export { openSheetLink, openImageSheetPackets, readBrowserSheetLink, type OpenedSheetLink } from './restore'
export { SHEET_IMAGE_URL, SHEET_IMAGE_SIDE } from './format'
export { sheetImageRuns } from './image-symbol'
export { SHEET_LINK_PREFIX }

export function createSheetImageRecoveryWorker(): Worker {
  return new Worker(new URL('./sheetRecovery.worker.ts', import.meta.url), { type: 'module' })
}

// QR Model 2 data codewords by correction level, versions 1 through 40.
const codewords = {
  M: [16, 28, 44, 64, 86, 108, 124, 154, 182, 216, 254, 290, 334, 365, 415, 453, 507, 563, 627, 669,
    714, 782, 860, 914, 1000, 1062, 1128, 1193, 1267, 1373, 1455, 1541, 1631, 1725, 1812, 1914, 1992, 2102, 2216, 2334],
  L: [19, 34, 55, 80, 108, 136, 156, 194, 232, 274, 324, 370, 428, 461, 523, 589, 647, 721, 795, 861,
    932, 1006, 1094, 1174, 1276, 1370, 1468, 1531, 1631, 1735, 1843, 1955, 2071, 2191, 2306, 2434, 2566, 2702, 2812, 2956],
}
type CorrectionLevel = keyof typeof codewords
interface SheetQrPayload { digits: string; whole: boolean; omitted: number }
export interface SheetQrCandidate extends SheetQrPayload { modules: number; level: CorrectionLevel }

function moduleCount(length: number, level: CorrectionLevel) {
  const numericBits = Math.floor(length / 3) * 10 + [0, 4, 7][length % 3]!
  const version = codewords[level].findIndex((capacity, i) =>
    4 + (i < 9 ? 8 : 16) + SHEET_LINK_PREFIX.length * 8 + 4 + (i < 9 ? 10 : i < 26 ? 12 : 14) + numericBits <= capacity * 8) + 1
  return version ? 17 + 4 * version + 8 : 0
}

interface QrPage {
  local: SheetLinkPage
  packets: SheetLinkPage[]
  tiers: Map<number, { packed: Uint8Array; digits?: string; whole: boolean; omitted: number; hasDialogue: boolean }[]>
  attempted: Set<string>
}
const sheets = new WeakMap<CutProject, { template: SheetTemplate; scope: string; sheet: LinkSheet; pages: Map<string, QrPage> }>()

function qrPage(project: CutProject, template: SheetTemplate, page: SheetPage, count: number, scope: string): QrPage {
  let cached = sheets.get(project)
  if (!cached || cached.template !== template || cached.scope !== scope) {
    cached = { template, scope, sheet: collectLinkSheet(project, template, scope), pages: new Map() }
    sheets.set(project, cached)
  }
  const key = [count, page.pageIndex, page.frameStart, page.frameEnd].join('/')
  let result = cached.pages.get(key)
  if (!result) {
    const whole = selectLinkPage(cached.sheet, page, count, true)
    const local = count === 1 ? whole : selectLinkPage(cached.sheet, page, count, false)
    result = { local, packets: count === 1 ? [whole] : [whole, local], tiers: new Map(), attempted: new Set() }
    if (cached.pages.size >= 64) cached.pages.delete(cached.pages.keys().next().value!)
    cached.pages.set(key, result)
  }
  return result
}

export function sheetQrMissingItems(project: CutProject, template: SheetTemplate, page: SheetPage, count: number, mask: number | 'all', scope = '') {
  return omittedItemNames(qrPage(project, template, page, count, scope).local.sheet, mask, template)
}

function payloadsForMask(cached: QrPage, mask: number) {
  const existing = cached.tiers.get(mask)
  if (existing) return existing
  const payloads = []
  for (const original of cached.packets) {
    const packet = limitLinkPage(original, mask)
    const key = Number(packet.whole) + '/' + packet.omitted
    if (cached.attempted.has(key)) continue
    cached.attempted.add(key)
    let packed: Uint8Array | undefined
    try { packed = encodeSheetPacket(packet) } catch { continue }
    if (packed && packed.length <= MAX_IMAGE_PACKET_BYTES) {
      const hasDialogue = packet.sheet.cues.some(cue => cue.role === 'sound' && cue.text)
      payloads.push({ packed, digits: packed.length <= MAX_LINK_BYTES ? digitsFromBytes(packed) : undefined, whole: packet.whole, omitted: packet.omitted, hasDialogue })
    }
  }
  cached.tiers.set(mask, payloads)
  return payloads
}

const attempts = [
  ...fullCueMasks.flatMap(mask => [
    { level: 'M' as const, masks: [mask] }, { level: 'L' as const, masks: [mask] },
  ]),
  { level: 'M', masks: reducedCueMasks },
] as const

export function* sheetQrCandidates(project: CutProject, template: SheetTemplate, page: SheetPage, count: number, scope = ''): Generator<SheetQrCandidate[]> {
  const cached = qrPage(project, template, page, count, scope)
  for (const { level, masks } of attempts) for (const mask of masks) {
    const candidates: SheetQrCandidate[] = []
    for (const { digits, whole, omitted, hasDialogue } of payloadsForMask(cached, mask)) {
      if (!digits || level === 'L' && !hasDialogue) continue
      const modules = moduleCount(digits.length, level)
      if (modules) candidates.push({ digits, whole, omitted, modules, level })
    }
    if (candidates.length) yield candidates
  }
}

const retentionOrder = [...fullCueMasks, ...reducedCueMasks]

/** Apply the same priorities even when retaining dialogue costs lower-priority memo text. */
export function richerSheetImage(project: CutProject, template: SheetTemplate, page: SheetPage, count: number, scope: string, normalOmissions?: number) {
  const cached = qrPage(project, template, page, count, scope)
  const cutoff = normalOmissions === undefined ? retentionOrder.length : retentionOrder.indexOf(normalOmissions)
  for (const mask of retentionOrder) {
    for (const payload of payloadsForMask(cached, mask)) {
      if (retentionOrder.indexOf(payload.omitted) < cutoff) return payload
    }
  }
  return undefined
}

export function sheetQrRuns(candidate: SheetQrCandidate) {
  const qr = qrcode(((candidate.modules - 25) / 4) as Parameters<typeof qrcode>[0], candidate.level)
  qr.addData(SHEET_LINK_PREFIX, 'Byte')
  qr.addData(candidate.digits, 'Numeric')
  qr.make()
  const runs: { x: number; y: number; width: number }[] = []
  for (let row = 0; row < qr.getModuleCount(); row++) {
    for (let col = 0; col < qr.getModuleCount();) {
      if (!qr.isDark(row, col)) {
        col++
        continue
      }
      const start = col
      do { col++ } while (col < qr.getModuleCount() && qr.isDark(row, col))
      runs.push({ x: start + 4, y: row + 4, width: col - start })
    }
  }
  return runs
}
