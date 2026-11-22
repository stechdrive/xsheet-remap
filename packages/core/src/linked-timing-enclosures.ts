import { sheetTimingRoleForEvent, sheetTimingRoleForKey, timingEventValueKind } from './project-shared'
import { timingEventIndex, timingFrameLowerBound, timingGroupKey, timingKeyIndex } from './timing-index'
import { clearTimingReferenceAt, clearTimingReferenceRange, timingReferenceAddress, type TimingReferenceRange } from './timing-reference'
import type { CutProject, ProcessTiming, SheetTimingRole, TimelineEvent, TimingEnclosure, TimingKey } from './types'

function columnEvents(timing: ProcessTiming, role: SheetTimingRole, track: string) {
  return timingEventIndex(timing.events).groups.get(timingGroupKey(role, track)) ?? []
}

export function timingEnclosureLabel(key: TimingKey | undefined) {
  // Imported CLIP cel names may differ by whitespace or leading zeroes.
  const label = key?.displayLabel ?? ''
  const text = label.trim()
  return text && !/^[○◯●]$/.test(text) ? label : ''
}

function entryLabel(keys: ReadonlyMap<string, TimingKey>, event: TimelineEvent) {
  return timingEventValueKind(event) === 'cell' ? timingEnclosureLabel(keys.get(event.keyId)) : ''
}

/** Snapshot a destination column before a paste clears or moves its original events. */
export function timingEnclosuresInColumn(project: CutProject, role: SheetTimingRole, track: string) {
  const result = new Map<string, TimingEnclosure>()
  const sheet = project.logicalSheet, keys = timingKeyIndex(sheet.keys)
  for (const timing of [sheet, ...Object.values(sheet.processTimings?.inactive ?? {})]) {
    if (!timing.referenceMarks?.length) continue
    const events = columnEvents(timing, role, track)
    for (const mark of timing.referenceMarks) {
      if (mark.sheetRole !== role || mark.paperTrack !== track) continue
      const event = events[timingFrameLowerBound(events, mark.frame)]
      if (event?.frame !== mark.frame) continue
      const label = entryLabel(keys, event)
      if (label && result.get(label) !== 'triangle') result.set(label, mark.shape ?? 'triangle')
    }
  }
  return result
}

function hasEnclosures(project: CutProject) {
  const sheet = project.logicalSheet
  return Boolean(sheet.referenceMarks?.length || Object.values(sheet.processTimings?.inactive ?? {}).some(timing => timing.referenceMarks?.length))
}

function selectedLabels(project: CutProject, range: TimingReferenceRange) {
  const selected = new Map<string, Set<string>>(), keys = timingKeyIndex(project.logicalSheet.keys)
  if (!(range.frameStart <= range.frameEnd)) return selected
  for (const track of new Set(range.paperTracks)) {
    const events = columnEvents(project.logicalSheet, range.role, track)
    const labels = new Set<string>()
    for (let index = timingFrameLowerBound(events, range.frameStart); index < events.length && events[index]!.frame <= range.frameEnd; index++) {
      const label = entryLabel(keys, events[index]!)
      if (label) labels.add(label)
    }
    if (labels.size) selected.set(track, labels)
  }
  return selected
}

// Labels identify sheet notation across processes. The keys and their registered
// artwork remain independent, even when two processes print the same number.
function syncLabels(
  project: CutProject, role: SheetTimingRole, selected: ReadonlyMap<string, ReadonlySet<string>>,
  choose: (existing: TimingEnclosure | undefined) => TimingEnclosure | undefined,
  clearedKeyIds?: ReadonlySet<string>,
): CutProject {
  if (!selected.size) return project
  const sheet = project.logicalSheet, keys = timingKeyIndex(sheet.keys)
  const processMarks = (timing: ProcessTiming) => ({
    timing, marks: new Map(timing.referenceMarks?.map(mark => [timingReferenceAddress(mark), mark])), changed: false,
  })
  const active = processMarks(sheet)
  const inactive = Object.entries(sheet.processTimings?.inactive ?? {}).map(([id, timing]) => ({ id, ...processMarks(timing) }))
  const processes = [active, ...inactive]
  type Group = { existing?: TimingEnclosure; entries: { process: typeof active; frame: number; address: string }[] }
  for (const [track, labels] of selected) {
    const groups = new Map<string, Group>()
    for (const process of processes) {
      for (const event of columnEvents(process.timing, role, track)) {
        const label = entryLabel(keys, event)
        if (clearedKeyIds?.has(event.keyId)) {
          if (process.marks.delete(timingReferenceAddress(event))) process.changed = true
          continue
        }
        if (!labels.has(label)) continue
        let group = groups.get(label)
        if (!group) {
          group = { entries: [] }
          groups.set(label, group)
        }
        const address = timingReferenceAddress(event), mark = process.marks.get(address)
        // In older sheets the same label can carry both shapes. Preserve the
        // reference triangle when inheriting; an explicit edit always wins.
        if (mark && group.existing !== 'triangle') group.existing = mark.shape ?? 'triangle'
        group.entries.push({ process, frame: event.frame, address })
      }
    }
    for (const group of groups.values()) {
      const shape = choose(group.existing)
      for (const { process, frame, address } of group.entries) {
        const mark = process.marks.get(address)
        if ((mark && (mark.shape ?? 'triangle')) === shape) continue
        if (shape) process.marks.set(address, { paperTrack: track, sheetRole: role, frame, ...(shape === 'circle' ? { shape } : {}) })
        else process.marks.delete(address)
        process.changed = true
      }
    }
  }
  if (!processes.some(process => process.changed)) return project
  const changedInactive = inactive.filter(process => process.changed)
  let bank = sheet.processTimings
  if (bank && changedInactive.length) {
    const next = { ...bank.inactive }
    for (const { id, timing, marks } of changedInactive) next[id] = { ...timing, referenceMarks: [...marks.values()] }
    bank = { ...bank, inactive: next }
  }
  return { ...project, logicalSheet: { ...sheet,
    ...(active.changed ? { referenceMarks: [...active.marks.values()] } : {}),
    ...(bank !== sheet.processTimings ? { processTimings: bank } : {}),
  } }
}

/** User commands act on drawing labels. Clearing also removes old positional annotations. */
export function setLinkedTimingReferenceRange(project: CutProject, range: TimingReferenceRange, enabled: boolean | TimingEnclosure) {
  const start = Math.round(range.frameStart), end = Math.round(range.frameEnd)
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start) return project
  const selection = { ...range, frameStart: start, frameEnd: end }
  const next = enabled ? project : clearTimingReferenceRange(project, selection)
  const shape = enabled === true ? 'triangle' : enabled || undefined
  return syncLabels(next, range.role, selectedLabels(project, selection), () => shape)
}

export function setTimingReferenceAt(project: CutProject, paperTrack: string, frame: number, role: SheetTimingRole, enabled: boolean | TimingEnclosure) {
  return setLinkedTimingReferenceRange(project, { role, paperTracks: [paperTrack], frameStart: frame, frameEnd: frame }, enabled)
}

export function hasTimingEnclosureEntries(project: CutProject, range: TimingReferenceRange) {
  return selectedLabels(project, range).size > 0
}

/** Batch operations such as renumbering or ACTION transfer already know which keys changed. */
export function inheritTimingEnclosuresForKeys(project: CutProject, keys: readonly TimingKey[]) {
  if (!hasEnclosures(project)) return project
  for (const role of ['action', 'cell'] as const) {
    const selected = new Map<string, Set<string>>()
    const clearedKeyIds = new Set<string>()
    for (const key of keys) {
      if (sheetTimingRoleForKey(key) !== role) continue
      const label = timingEnclosureLabel(key)
      let labels = selected.get(key.paperTrack)
      if (!labels) {
        labels = new Set()
        selected.set(key.paperTrack, labels)
      }
      if (label) labels.add(label)
      else clearedKeyIds.add(key.keyId)
    }
    project = syncLabels(project, role, selected, existing => existing, clearedKeyIds)
  }
  return project
}

/** Apply the destination number's enclosure as part of placing its timing event. */
export function inheritTimingEnclosure(before: CutProject, next: CutProject, event: TimelineEvent,
  options: { defaultEnclosure?: TimingEnclosure; enclosure?: TimingEnclosure }) {
  const sheet = before.logicalSheet
  if (!options.enclosure && !options.defaultEnclosure && !hasEnclosures(before)) return next
  const role = sheetTimingRoleForEvent(event), track = event.paperTrack
  const keys = timingKeyIndex(next.logicalSheet.keys), label = entryLabel(keys, event)
  const mark = sheet.referenceMarks?.find(item => item.paperTrack === track && item.sheetRole === role && item.frame === event.frame)
  if (!label) return mark ? clearTimingReferenceAt(next, track, event.frame, role) : next
  if (mark) {
    const column = columnEvents(sheet, role, track), previous = column[timingFrameLowerBound(column, event.frame)]
    if (previous?.frame !== event.frame || entryLabel(keys, previous) !== label) next = clearTimingReferenceAt(next, track, event.frame, role)
  }
  return syncLabels(next, role, new Map([[track, new Set([label])]]), existing => options.enclosure ?? existing ?? options.defaultEnclosure)
}
