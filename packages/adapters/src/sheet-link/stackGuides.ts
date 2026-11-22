import type { StackGuideLabel } from '@xsheet-remap/core'
import { invalid, Reader, Writer } from './bytes'

/** Printed instructions are independent of CLIP layers, asset IDs and process registrations. */
export type LinkStackGuide = Pick<StackGuideLabel, 'label' | 'kind' | 'placement' | 'stackBand' | 'displayRole' |
  'gapIndex' | 'insertAfterPaperTrack' | 'orderInGap' | 'viewTemplateId' | 'viewSnapIndex' | 'exportAsStaticCell'>

export function sheetStackGuide(guide: StackGuideLabel): LinkStackGuide {
  const { label, kind, placement, stackBand, displayRole, gapIndex, insertAfterPaperTrack,
    orderInGap, viewTemplateId, viewSnapIndex, exportAsStaticCell } = guide
  return { label, kind, placement, stackBand, displayRole, gapIndex, insertAfterPaperTrack,
    orderInGap, viewTemplateId, viewSnapIndex, exportAsStaticCell }
}

const kinds = ['background', 'book', 'reference', 'camera-note', 'memo', 'other'] as const
const placements = [undefined, 'between-cells', 'above-cells'] as const
const bands = [undefined, 'cell-interleave', 'camera-note', 'memo'] as const
const maxGuides = 4096

// Ordinary BG/BOOK flags need only the label text, type/role, gap and one options byte.
const placementOverride = 1, bandOverride = 2, anchorOverride = 4
const hasOrder = 8, templateOverride = 16, hasSnap = 32

export function writeStackGuides(out: Writer, guides: LinkStackGuide[], names: string[], templateId: string) {
  if (guides.length > maxGuides) invalid()
  out.uint(guides.length)
  for (const g of guides) {
    if (!g.label.trim() || g.gapIndex > names.length || !Number.isFinite(g.orderInGap) ||
      (g.viewSnapIndex !== undefined && g.viewSnapIndex > 0xffffffff)) invalid()
    out.text(g.label)
    out.uint(kinds.indexOf(g.kind) * 4 + Number(g.displayRole === 'cell') + 2 * Number(g.exportAsStaticCell))
    out.uint(g.gapIndex)
    const options = (g.placement !== 'between-cells' ? placementOverride : 0) |
      (g.stackBand !== 'cell-interleave' ? bandOverride : 0) |
      (g.insertAfterPaperTrack !== names[g.gapIndex - 1] ? anchorOverride : 0) |
      (g.orderInGap !== 0 ? hasOrder : 0) | (g.viewTemplateId !== templateId ? templateOverride : 0) |
      (g.viewSnapIndex !== undefined ? hasSnap : 0)
    out.uint(options)
    if (options & placementOverride) out.uint(placements.indexOf(g.placement))
    if (options & bandOverride) out.uint(bands.indexOf(g.stackBand))
    if (options & anchorOverride) out.text(g.insertAfterPaperTrack ?? '')
    if (options & hasOrder) out.text(String(g.orderInGap))
    if (options & templateOverride) out.text(g.viewTemplateId ?? '')
    if (g.viewSnapIndex !== undefined) out.uint(g.viewSnapIndex)
  }
}

export function readStackGuides(r: Reader, names: string[], templateId: string): LinkStackGuide[] {
  const count = r.uint(maxGuides)
  if (!count) invalid()
  return Array.from({ length: count }, () => {
    const label = r.text(), flags = r.uint(kinds.length * 4 - 1)
    const kind = kinds[flags >> 2]!, displayRole = flags & 1 ? 'cell' : 'action'
    const gapIndex = r.uint(names.length), options = r.uint(63)
    const placement = options & placementOverride ? placements[r.uint(placements.length - 1)] : 'between-cells'
    const stackBand = options & bandOverride ? bands[r.uint(bands.length - 1)] : 'cell-interleave'
    const insertAfterPaperTrack = options & anchorOverride ? r.text() || undefined : names[gapIndex - 1]
    const order = options & hasOrder ? r.text() : '0', orderInGap = Number(order)
    const viewTemplateId = options & templateOverride ? r.text() || undefined : templateId
    const viewSnapIndex = options & hasSnap ? r.uint() : undefined
    if (!label.trim() || !Number.isFinite(orderInGap) || String(orderInGap) !== order) invalid()
    return { label, kind, placement, stackBand, displayRole, gapIndex, insertAfterPaperTrack, orderInGap,
      viewTemplateId, viewSnapIndex, exportAsStaticCell: !!(flags & 2) }
  })
}
