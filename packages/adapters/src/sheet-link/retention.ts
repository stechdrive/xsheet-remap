import type { SheetTemplate } from '@xsheet-remap/core'
import type { LinkSheet, SheetLinkPage } from './model'

// The first two bits were already used by printed links. New links can distinguish the two lanes.
export const omittedPart = { legacyCues: 1, fields: 2, dialogue: 4, sound: 8, camera: 16 } as const
const { dialogue, sound, camera, fields } = omittedPart

// At each level keep supplementary text too if it fits. Keep both sets of directions
// before trying either alone. A full SOUND lane can still fit when CAMERA is very large.
export const fullCueMasks = [0, fields]
export const reducedCueMasks = [dialogue, sound, camera, camera | dialogue, sound | camera]
  .flatMap(mask => [mask, mask | fields])

export function limitLinkPage(page: SheetLinkPage, mask: number): SheetLinkPage {
  if (!mask) return page
  let omitted = 0
  const cues = page.sheet.cues.flatMap(cue => {
    const role = cue.role === 'sound' ? sound : camera
    if (mask & role) {
      omitted |= role
      return []
    }
    if (mask & dialogue && cue.role === 'sound' && cue.text) {
      omitted |= dialogue
      return [{ ...cue, text: '', textOmitted: true as const }]
    }
    return [cue]
  })
  if (mask & fields && page.sheet.fields.length) omitted |= fields
  return omitted ? { ...page, omitted, sheet: { ...page.sheet, cues, fields: omitted & fields ? [] : page.sheet.fields } } : page
}

/** Describe only populated items on the physical page. Never copy dialogue or memo contents into the warning. */
export function omittedItemNames(sheet: LinkSheet, mask: number | 'all', template: SheetTemplate): string[] {
  const items: string[] = []
  if (mask === 'all') {
    items.push(...[sheet.title && 'タイトル', sheet.episode && '話数', sheet.scene && 'シーン', sheet.cut && 'カット番号'].filter(Boolean),
      '尺・FPS・ページ情報')
    if (sheet.columns.some(c => c.index % 2 === 0)) items.push('ACTION')
    if (sheet.columns.some(c => c.index % 2 === 1)) items.push('CEL')
    if (sheet.guides.length) items.push('BG・BOOKなどの追加ラベル')
    mask = sound | dialogue | camera | fields
  }
  const add = (name: string, count: number) => { if (count) items.push(name + '（' + count + '件）') }
  const sounds = sheet.cues.filter(c => c.role === 'sound')
  if (mask & sound) add('SOUNDのラベル・区間', sounds.length)
  if (mask & (dialogue | sound)) add('セリフ本文', sounds.filter(c => c.text).length)
  if (mask & camera) add('CAMERA指示', sheet.cues.length - sounds.length)
  if (mask & fields) {
    const other = new Map<string, number>()
    for (const [scope, key] of sheet.fields) {
      const label = scope.startsWith('note') || key === 'memo.body' ? 'MEMO' : scope === 'worker' ? '担当者'
        : scope === 'custom' ? key : template.fields?.find(f => f.fieldId === key)?.label ?? key
      other.set(label, (other.get(label) ?? 0) + 1)
    }
    for (const [label, count] of other) add(label, count)
  }
  return items
}
