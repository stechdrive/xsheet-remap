import { digitalStandardSheetTemplate, standardA3SheetTemplate, withSheetTemplatePaperTracks,
  type NormalizedRect, type SheetTemplate } from '@xsheet-remap/core'

const standardKinds = new WeakMap<SheetTemplate, 'paper' | 'digital' | null>()

export function isPaperSheetTemplate(template: SheetTemplate): boolean {
  return template.templateKind !== 'digital-native' && !template.layoutMode?.endsWith('-digital')
    && (template.page.isPhysical !== false || template.templateKind?.includes('paper') === true)
}

/** Templates are immutable. Copies authored by the user have their own ID; also reject
 * externally edited definitions that retained a built-in ID. Logical track changes are data.
 */
export function standardSheetTemplateKind(template: SheetTemplate): 'paper' | 'digital' | null {
  if (standardKinds.has(template)) return standardKinds.get(template)!
  const base = [standardA3SheetTemplate, digitalStandardSheetTemplate].find(item => item.templateId === template.templateId)
  const kind = base && (base === template || sameDefinition(
    comparableDefinition(template), comparableDefinition(withSheetTemplatePaperTracks(base, template.defaults.paperTracks)),
  )) ? base === standardA3SheetTemplate ? 'paper' : 'digital' : null
  standardKinds.set(template, kind)
  return kind
}

function comparableDefinition(template: SheetTemplate) {
  // Applying an untouched paper preset quantizes its rectangles to page pixels.
  const rect = (r: NormalizedRect) => [Math.round(r.x * template.page.widthPx), Math.round(r.y * template.page.heightPx),
    Math.round(r.w * template.page.widthPx), Math.round(r.h * template.page.heightPx)]
  return { ...template,
    calibration: template.calibration && { ...template.calibration,
      targetRect: template.calibration.targetRect && rect(template.calibration.targetRect) },
    regions: template.regions.map(region => ({ ...region, rect: rect(region.rect) })),
  }
}

function sameDefinition(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>
  const keys = Object.keys(left).filter(key => left[key] !== undefined)
  return keys.length === Object.keys(right).filter(key => right[key] !== undefined).length
    && keys.every(key => sameDefinition(left[key], right[key]))
}

/** Both standard sheets print the same 300-pixel recovery field at the A3 design pitch.
 * Keep this export default separate from the pixel-based digital template saved in XSR files.
 */
export function sheetImageExportDpi(template: SheetTemplate): number {
  if (template.page.dpi !== undefined) return template.page.dpi
  const reference = standardSheetTemplateKind(template) === 'digital' ? standardA3SheetTemplate : template
  return reference.page.dpi ?? 72
}
