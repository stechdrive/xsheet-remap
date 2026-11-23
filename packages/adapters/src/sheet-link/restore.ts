import {
  createProjectFromTrackLabels, createSheetPages, digitalStandardSheetTemplate, standardA3SheetTemplate,
  timingSpecialMarkerKeyId, withSheetTemplatePaperTracks, type CutProject, type SheetTemplate,
} from '@xsheet-remap/core'
import { bytesFromDigits, digitsFromBytes, invalid, MAX_IMAGE_DIGITS, MAX_LINK_EVENTS } from './bytes'
import { MAX_IMAGE_PACKET_BYTES } from './format'
import type { LinkCue, SheetLinkPage } from './model'
import { decodeSheetLink, decodeSheetPacket } from './packet'
import { restoreTextNote } from './textNotes'
import { omittedPart } from './retention'

export interface OpenedSheetLink { workspace?: { project: CutProject; template: SheetTemplate }; message: string; error?: boolean }

function header(packet: SheetLinkPage) {
  const s = packet.sheet
  return JSON.stringify([s.group, packet.pages, s.title, s.episode, s.scene, s.cut, s.fps, s.origin, s.duration,
  s.pre, s.post, s.digital, s.names, s.vacant, s.guides])
}

function missingParts(packet: SheetLinkPage) {
  const { legacyCues, sound, dialogue, camera } = omittedPart
  const mask = packet.omitted & legacyCues ? packet.omitted | sound | camera : packet.omitted
  return (mask & ~legacyCues) | (mask & sound ? dialogue : 0)
}

function covers(a: SheetLinkPage, b: SheetLinkPage) {
  return (a.whole || !b.whole) && (missingParts(a) & ~missingParts(b)) === 0
}

export function restoreSheetLink(current: SheetLinkPage, others: SheetLinkPage[] = []): OpenedSheetLink {
  const s = current.sheet, identity = header(current)
  const template = withSheetTemplatePaperTracks(s.digital ? digitalStandardSheetTemplate : standardA3SheetTemplate, s.names)
  const pages = createSheetPages(template, s.duration + s.pre + s.post, s.origin - s.pre)
  const packets = [...others.filter(p => header(p) === identity), current]
  const seenPages = new Set<number>(), all = packets.some(p => p.whole)
  const project = createProjectFromTrackLabels(s.names, {
    template, projectId: 'sheet-qr-' + Array.from(s.group).join('-'),
    cut: { title: s.title, episode: s.episode, scene: s.scene, cut: s.cut }
  })
  if (project.logicalSheet.paperTracks.length !== s.names.length || pages.length !== current.pages) invalid()
  const sheet = project.logicalSheet
  sheet.fps = s.fps
  sheet.frameOrigin = s.origin
  sheet.durationFrames = s.duration
  sheet.workRange = { preRollFrames: s.pre, postRollFrames: s.post, showPreRoll: !!s.pre, showPostRoll: !!s.post }
  sheet.vacantPaperColumns = s.vacant
  // Guides describe the entire sheet and are repeated on partial pages. Restore them once.
  project.stackGuideLabels = s.guides.map((guide, i) => ({ ...guide, labelId: 'qr-guide-' + i, assetIds: [] }))
  project.sheetView.activePageId = 'page_' + current.page
  if (pages.length > 1) project.sheetView.viewMode = 'single-page'
  const keys = new Map<string, string>(), events = new Set<string>(), marks = new Set<string>(), cues = new Map<number, LinkCue>()
  const notes = new Map<string, [string, string, string]>()
  const missingByPage = new Map<number, number>()
  let count = 0
  for (const p of packets) {
    const bounds = pages[p.page - 1]
    if (!bounds || bounds.frameStart !== p.from || bounds.frameEnd !== p.to) invalid()
    seenPages.add(p.page)
    for (let i = p.whole ? 1 : p.page; i <= (p.whole ? p.pages : p.page); i++) {
      missingByPage.set(i, (missingByPage.get(i) ?? ~0) & missingParts(p))
    }
    for (const col of p.sheet.columns) {
      const paperTrack = s.names[col.index >> 1]!, sheetRole = col.index % 2 ? 'cell' : 'action'
      for (const [frame, value] of col.points) {
        const address = col.index + '/' + frame
        if (events.has(address)) continue
        events.add(address)
        if (++count > MAX_LINK_EVENTS) invalid()
        const valueKind = typeof value !== 'number' ? 'cell' : (['blank', 'inbetween', 'reverse'] as const)[value]
        let keyId: string
        if (valueKind === 'cell') {
          const key = JSON.stringify([col.index, value])
          keyId = keys.get(key) ?? 'qr-key-' + keys.size
          if (!keys.has(key)) {
            const [displayLabel, paperToken] = Array.isArray(value) ? value : [String(value), String(value)]
            sheet.keys.push({ keyId, paperTrack, sheetRole, displayLabel, paperToken, createdFrom: 'import' })
            keys.set(key, keyId)
          }
        } else keyId = timingSpecialMarkerKeyId(valueKind)
        sheet.events.push({ eventId: 'qr-event-' + address, paperTrack, sheetRole, frame, valueKind, keyId, source: 'import' })
      }
      for (const [frame, shape] of col.marks) {
        const key = col.index + '/' + frame + '/' + shape
        if (marks.has(key)) continue
        marks.add(key)
        if (++count > MAX_LINK_EVENTS) invalid()
        sheet.referenceMarks!.push({ paperTrack, sheetRole, frame, shape })
      }
    }
    for (const cue of p.sheet.cues) {
      const existing = cues.get(cue.id)
      if (!existing || existing.textOmitted && !cue.textOmitted) cues.set(cue.id, cue)
    }
    const form = project.sheetFormData
    for (const [scope, key, value, kind = 'text'] of p.sheet.fields) {
      if (scope === 'worker') project.cut.worker = value
      else if (scope === 'custom') (project.cut.custom ??= {})[key] = value
      else if (scope.startsWith('note')) notes.set(scope + '/' + key, [scope, key, value])
      else {
        const fields = scope === 'cut' || scope === 'production' || scope === 'revision' ? form[scope] : (form.pages[scope] ??= {})
        if (kind === 'number') fields[key] = { kind, value: Number(value) }
        else if (kind === 'duration') fields[key] = { kind, frames: Number(value) }
        else if (kind === 'boolean') fields[key] = { kind, value: value === 'true' }
        else fields[key] = { kind, value }
      }
    }
  }
  for (const cue of cues.values()) {
    const lanes = sheet.timelineSections.find(section => section.role === cue.role)!.lanes!
    while (lanes.length <= cue.lane) lanes.push({ laneId: 'qr-' + cue.role + '-' + lanes.length, order: lanes.length, label: String(lanes.length + 1) })
    const lane = lanes[cue.lane]!
    if (cue.laneName) lane.label = cue.laneName
    project.timedRangeCues.push({
      cueId: 'qr-cue-' + cue.id, role: cue.role, frameStart: cue.frameStart, frameEnd: cue.frameEnd,
      laneId: lane.laneId, label: cue.label, text: cue.text, camera: cue.camera, source: 'import'
    })
  }
  for (const [scope, key, value] of notes.values()) project.memos.push(restoreTextNote(scope, key, value, project))
  sheet.events.sort((a, b) => a.frame - b.frame)
  const done = all || seenPages.size === pages.length
  const progress = done ? '全' + pages.length + 'ページを復元しました。' :
    '全' + pages.length + 'ページ中' + seenPages.size + 'ページを復元しました。残りのページも同じブラウザで読み取ってください。'
  const mask = [...missingByPage.values()].reduce((a, b) => a | b, 0)
  const missing = [mask & omittedPart.sound && 'SOUND', mask & omittedPart.camera && 'CAMERA',
    [...cues.values()].some(c => c.textOmitted) && 'セリフ本文', mask & omittedPart.fields && 'MEMOなどの補足文字'].filter(Boolean).join('、')
  return { workspace: { project, template }, message: progress + (missing ? ' 容量のため一部の' + missing + 'は省略されています。' : '') }
}

/** Page data is carried by the URL. The short local history only joins separate scans. */
export function readBrowserSheetLink(hash: string): OpenedSheetLink {
  let storage: Storage | undefined
  try { storage = window.localStorage } catch { /* A single scan still works. */ }
  return openSheetLink(hash, storage)
}

type PageStorage = Pick<Storage, 'getItem' | 'setItem'>

export function openSheetLink(hash: string, storage?: PageStorage): OpenedSheetLink {
  try {
    if (!hash.startsWith('#s=')) invalid()
    const digits = hash.slice(3)
    return openCachedPage(decodeSheetLink(digits), digits, storage)
  } catch { return { error: true, message: 'シートQRを復元できませんでした。印刷されたQRをもう一度読み取ってください。' } }
}

export function openImageSheetPackets(packets: Uint8Array[], storage?: PageStorage): OpenedSheetLink {
  if (!packets.length || packets.length > 32) invalid()
  const pending = new Map<string, string>()
  const batch: PageStorage = { getItem: key => pending.get(key) ?? storage?.getItem(key) ?? null, setItem: (key, value) => { pending.set(key, value) } }
  let identity: string | undefined, result: OpenedSheetLink | undefined
  for (const bytes of packets) {
    if (bytes.length > MAX_IMAGE_PACKET_BYTES) invalid()
    const packet = decodeSheetPacket(bytes), id = header(packet)
    if (identity && identity !== id) throw new Error('異なるカットまたは更新前後のシートが混在しています。同じ版の画像を選んでください。')
    identity = id
    result = openCachedPage(packet, digitsFromBytes(bytes), batch)
  }
  if (!result) return invalid()
  try {
    if (!storage && pending.size) throw new Error()
    for (const [key, value] of pending) storage?.setItem(key, value)
  } catch { result.message += ' 読み取り済みページをこのブラウザに記憶できません。' }
  return result
}

function openCachedPage(current: SheetLinkPage, digits: string, storage?: PageStorage): OpenedSheetLink {
  const id = Array.from(current.sheet.group, b => b.toString(16).padStart(2, '0')).join('')
  const prefix = 'xsheet-remap:qr:1:' + id + ':', others: SheetLinkPage[] = []
  const samePage: { digits: string; packet: SheetLinkPage }[] = []
  let saved = true, tooLarge = false, digitsRead = digits.length, eventsRead = 0
  if (current.pages > 1 && !(current.whole && !current.omitted)) {
    const identity = header(current)
    scan: for (let i = 1; i <= current.pages; i++) {
      try {
        const data = storage?.getItem(prefix + i)
        if (!data || data.length > 24 * (MAX_IMAGE_DIGITS + 1)) continue
        for (const entry of data.split('.', 25)) {
          if (entry === digits || entry.length > MAX_IMAGE_DIGITS) continue
          digitsRead += entry.length
          if (digitsRead > 2_000_000) {
            tooLarge = true
            break scan
          }
          const part = decodeSheetPacket(bytesFromDigits(entry, MAX_IMAGE_PACKET_BYTES))
          if (part.page === i && header(part) === identity) {
            eventsRead += part.sheet.columns.reduce((n, c) => n + c.points.length + c.marks.length,
              part.sheet.guides.length + part.sheet.cues.length + part.sheet.fields.length)
            if (eventsRead > MAX_LINK_EVENTS * 2) {
              tooLarge = true
              break scan
            }
            // All matching pages repeat the same labels. Keep one decoded copy in memory.
            part.sheet.guides = current.sheet.guides
            others.push(part)
            if (i === current.page) samePage.push({ digits: entry, packet: part })
          }
        }
      } catch { /* Ignore a damaged or inaccessible cached scan. */ }
    }
  }
  const result = restoreSheetLink(current, tooLarge ? [] : others)
  if (tooLarge) result.message += ' 記憶済みのシートが結合上限を超えたため、今回はこのQRの内容を表示しています。'
  if (current.pages > 1 && !tooLarge) {
    // A whole-cut scan and a richer single-page scan can complement each other.
    // Decimal packets have no dots; older one-packet cache entries work unchanged.
    const entries = samePage.some(entry => covers(entry.packet, current))
      ? samePage.map(entry => entry.digits)
      : [...samePage.filter(entry => !covers(current, entry.packet)).map(entry => entry.digits), digits]
    try { if (storage) storage.setItem(prefix + current.page, entries.join('.')); else saved = false } catch { saved = false }
    if (!current.whole && !saved) result.message += ' このブラウザでは読み取り済みページを記憶できません。'
  }
  return result
}
