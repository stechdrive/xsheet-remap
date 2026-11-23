import type { NormalizedRect, SheetTemplate, SheetTemplatePageSize } from '@xsheet-remap/core'
import { standardSheetTemplateKind } from './standardSheetTemplate'
import { APP_LINK_QR_MODULE_COUNT, APP_LINK_QR_RUNS, APP_LINK_URL } from './appLinkQr'

export type SheetTemplateBranding = {
  url: string
  qrRect: NormalizedRect
  qrPath: string
  warning?: string
  name: { text: string; x: number; y: number; fontSizePx: number; color: string }
}

/** Keep the full-width memo and timing area; reserve only the digital metadata row's end. */
export function reserveSheetBrandingSpace(template: SheetTemplate, regionId: string,
  rect: NormalizedRect, pageSize: SheetTemplatePageSize): NormalizedRect {
  return regionId === 'digital_metadata_form' && standardSheetTemplateKind(template) === 'digital'
    ? { ...rect, w: rect.w - (APP_LINK_QR_MODULE_COUNT * 3 + 12) / pageSize.widthPx }
    : rect
}

export function buildSheetTemplateBranding(template: SheetTemplate, pageSize: SheetTemplatePageSize): SheetTemplateBranding | null {
  const kind = standardSheetTemplateKind(template)
  if (!kind) return null
  const { widthPx, heightPx } = pageSize
  const pitch = kind === 'paper' ? 2 : 3
  const size = APP_LINK_QR_MODULE_COUNT * pitch
  const right = widthPx - (kind === 'paper' ? 36 : 32)
  const left = right - size, top = kind === 'paper' ? 47 : 24
  return {
    url: APP_LINK_URL,
    qrRect: { x: left / widthPx, y: top / heightPx, w: size / widthPx, h: size / heightPx },
    qrPath: APP_LINK_QR_RUNS.map(run => {
      const x = (left + run.x * pitch) / widthPx, y = (top + run.y * pitch) / heightPx
      const w = run.width * pitch / widthPx, h = pitch / heightPx
      return `M${x} ${y}h${w}v${h}h${-w}z`
    }).join(''),
    name: { text: 'xsheet-remap', x: right / widthPx, y: (heightPx - (kind === 'paper' ? 32 : 40)) / heightPx,
      fontSizePx: kind === 'paper' ? 14 : 18, color: '#657067' },
  }
}
