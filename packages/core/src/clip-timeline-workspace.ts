import type { CutProject, ExportTrackFrame, SheetTimingRole, TimelineEvent } from './types'
import { NULL_CELL_KEY_ID } from './types'
import { bindClipCel, clipEffectiveCel } from './clip-document'
import { baseTimingProcessId, selectTimingProcess, timingForProcess } from './process-timing'
import { sheetTimingRoleForEvent, timingEventValueKind } from './project-shared'
import { clearEvent, setEvent } from './project-timing'

/** Both native keys and sheet intervals are sorted by their start frame. */
export function heldClipKey<T extends { frame: number }>(
  keys: readonly T[] | undefined,
  frame: number,
): T | undefined {
  if (!keys) return undefined
  let low = 0,
    high = keys.length
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (keys[middle].frame <= frame) low = middle + 1
    else high = middle
  }
  return keys[low - 1]
}
/** Sparse overrides let a common sheet retain independent native track edits. */
export function validateNativeTrackEdits(
  tracks: Record<string, (ExportTrackFrame & { remove?: true })[]> | undefined,
) {
  if (tracks === undefined) return
  if (!tracks || typeof tracks !== 'object' || Array.isArray(tracks))
    throw new Error('CLIPのトラック編集が不正です。')
  for (const frames of Object.values(tracks)) {
    if (
      !Array.isArray(frames) ||
      frames.some(
        (key, i) =>
          !key ||
          !Number.isSafeInteger(key.frame) ||
          (key.value !== null && typeof key.value !== 'string') ||
          (key.remove !== undefined && key.remove !== true) ||
          (i > 0 && frames[i - 1].frame >= key.frame),
      )
    )
      throw new Error('CLIPのセル指定が不正です。')
  }
}
export function applyDirectClipKeys(
  frames: ExportTrackFrame[],
  overrides?: (ExportTrackFrame & { remove?: true })[],
) {
  if (!overrides?.length) return frames
  const byFrame = new Map(frames.map((key) => [key.frame, key]))
  for (const key of overrides) {
    if (key.remove) byFrame.delete(key.frame)
    else byFrame.set(key.frame, { frame: key.frame, value: key.value })
  }
  return [...byFrame.values()].sort((a, b) => a.frame - b.frame)
}

export function clipTrackExposures(project: CutProject, cutId: string, role: SheetTimingRole) {
  const doc = project.clipDocument
  if (!doc) return []
  const source = doc.sourceTimelines?.find((t) => t.id === doc.timelineIds?.[cutId])
  const bindings = new Map(project.bindings.map((b) => [JSON.stringify([b.slotId, b.keyId]), b]))
  const nodes = new Map(doc.nodes.map((n) => [n.id, n]))
  const targets = new Map(doc.targets.map((t) => [t.folderId, t]))
  const slots = new Map(project.cspTrackSlots.map((s) => [s.slotId, s]))
  const streams = new Map<string, TimelineEvent[]>()
  for (const process of project.correctionLayers) {
    for (const event of timingForProcess(project.logicalSheet, process.layerId).events) {
      if (sheetTimingRoleForEvent(event) !== role || !['cell', 'blank'].includes(timingEventValueKind(event)))
        continue
      const address = JSON.stringify([process.layerId, event.paperTrack])
      const events = streams.get(address) ?? []
      events.push(event)
      streams.set(address, events)
    }
  }
  return doc.nodes
    .filter((n) => n.kind === 'animation')
    .reverse()
    .map((node) => {
      const target = targets.get(node.id),
        slot = target && slots.get(target.slotId)
      const events = streams.get(JSON.stringify([slot?.correctionLayerId, slot?.paperTrack])) ?? []
      const frames = slot
        ? events
            .map((event) => {
              const binding = bindings.get(JSON.stringify([slot.slotId, event.keyId]))
              const cel = binding?.clipLayerId && nodes.get(binding.clipLayerId)
              const value = event.keyId === NULL_CELL_KEY_ID ? null : cel ? cel.name : (binding?.cspCellName ?? null)
              return { frame: event.frame - project.logicalSheet.frameOrigin, value }
            })
            .sort((a, b) => a.frame - b.frame)
        : (project.logicalSheet.rawClipFrames?.[node.id] ??
          source?.tracks.find((t) => t.layerId === node.id)?.frames ??
          [])
      let visible = node.visible,
        parent = node.parentId
      while (visible && parent) {
        const n = nodes.get(parent)
        visible = !!n?.visible
        parent = n?.parentId ?? null
      }
      return {
        node,
        slot,
        frames: applyDirectClipKeys(frames, project.logicalSheet.directClipKeys?.[JSON.stringify([node.id, role])]),
        visible,
      }
    })
}

export function setTrackExposure(
  project: CutProject,
  cutId: string,
  folderId: string,
  role: SheetTimingRole,
  frame: number,
  value: string | null | undefined,
): CutProject {
  const doc = project.clipDocument!
  const track = clipTrackExposures(project, cutId, role).find((t) => t.node.id === folderId)
  if (!track || !Number.isSafeInteger(frame)) throw new Error('セル指定の対象が見つかりません。')
  const time = doc.sourceTimelines?.find((t) => t.id === doc.timelineIds?.[cutId])
  const source = time?.tracks.find((t) => t.layerId === folderId)
  if (source?.error) throw new Error(source.error)
  if (track.node.locked) throw new Error('レイヤーは保護されています。')
  const cel = value == null ? undefined : clipEffectiveCel(doc, folderId, value)
  if (value != null && !cel) throw new Error('元フォルダーのセルを選択してください。')
  if (
    track.slot &&
    !project.logicalSheet.processTimings &&
    track.slot.correctionLayerId !== baseTimingProcessId(project)
  ) {
    const key = JSON.stringify([folderId, role])
    const others = (project.logicalSheet.directClipKeys?.[key] ?? []).filter((k) => k.frame !== frame)
    const changed = value === undefined ? { frame, value: null, remove: true as const } : { frame, value }
    const overrides = [...others, changed].sort((a, b) => a.frame - b.frame)
    return {
      ...project,
      logicalSheet: {
        ...project.logicalSheet,
        directClipKeys: { ...project.logicalSheet.directClipKeys, [key]: overrides },
      },
    }
  }
  if (track.slot?.correctionLayerId) {
    const process = track.slot.correctionLayerId,
      column = track.slot.paperTrack,
      absolute = frame + project.logicalSheet.frameOrigin
    const active = project.logicalSheet.processTimings?.activeProcessId
    const edited =
      value === undefined
        ? clearEvent(selectTimingProcess(project, process), column, absolute, role)
        : cel
          ? bindClipCel(project, cel.id, column, absolute, role, process, true)
          : setEvent(selectTimingProcess(project, process), column, absolute, NULL_CELL_KEY_ID, role)
    return active ? selectTimingProcess(edited, active) : edited
  }
  const frames: ExportTrackFrame[] = [
    ...track.frames.filter((key) => key.frame !== frame),
    ...(value === undefined ? [] : [{ frame, value }]),
  ].sort((a, b) => a.frame - b.frame)
  return {
    ...project,
    logicalSheet: {
      ...project.logicalSheet,
      rawClipFrames: { ...project.logicalSheet.rawClipFrames, [folderId]: frames },
    },
  }
}

function exposureEvents(events: TimelineEvent[], column: string, role: SheetTimingRole) {
  return events
    .filter(
      (e) =>
        e.paperTrack === column &&
        sheetTimingRoleForEvent(e) === role &&
        ['cell', 'blank'].includes(timingEventValueKind(e)),
    )
    .sort((a, b) => a.frame - b.frame)
}

export function followBaseExposure(
  project: CutProject,
  process: string,
  column: string,
  role: SheetTimingRole,
  frame: number,
  enabled: boolean,
) {
  const base = baseTimingProcessId(project),
    active = project.logicalSheet.processTimings?.activeProcessId
  if (!active || process === base) throw new Error('独立タイミングを持つ修正工程を選択してください。')
  const baseEvents = exposureEvents(timingForProcess(project.logicalSheet, base).events, column, role)
  const working = selectTimingProcess(project, process)
  const events = exposureEvents(working.logicalSheet.events, column, role)
  const current = heldClipKey(events, frame),
    anchor = heldClipKey(baseEvents, frame)
  if (!current || !anchor) throw new Error('この区間の基準と修正のセル指定が必要です。')
  const next = events[events.indexOf(current) + 1],
    end = baseEvents[baseEvents.indexOf(anchor) + 1]
  const updated = working.logicalSheet.events.map((e) => {
    if (e === current) return { ...e, followBaseEventId: enabled ? anchor.eventId : undefined }
    if (next && e === next && end && e.frame === end.frame)
      return { ...e, followBaseEventId: enabled ? end.eventId : undefined }
    return e
  })
  return synchronizeFollowedExposures(
    selectTimingProcess({ ...working, logicalSheet: { ...working.logicalSheet, events: updated } }, active),
  )
}

export function synchronizeFollowedExposures(project: CutProject): CutProject {
  const active = project.logicalSheet.processTimings?.activeProcessId
  if (!active) return project
  const base = baseTimingProcessId(project)
  const anchors = new Map(timingForProcess(project.logicalSheet, base).events.map((e) => [e.eventId, e]))
  let result = project
  for (const process of project.correctionLayers) {
    if (process.layerId === base) continue
    const timing = timingForProcess(project.logicalSheet, process.layerId)
    if (!timing.events.some((e) => e.followBaseEventId)) continue
    const events = timing.events.map((e) => {
      if (!e.followBaseEventId) return e
      const anchor = anchors.get(e.followBaseEventId)
      return !anchor ||
        anchor.paperTrack !== e.paperTrack ||
        sheetTimingRoleForEvent(anchor) !== sheetTimingRoleForEvent(e)
        ? { ...e, followBaseEventId: undefined }
        : e.frame === anchor.frame
          ? e
          : { ...e, frame: anchor.frame }
    })
    if (events.every((e, i) => e === timing.events[i])) continue
    if (
      new Set(events.map((e) => JSON.stringify([e.paperTrack, sheetTimingRoleForEvent(e), e.frame]))).size !==
      events.length
    )
      throw new Error('基準への追従先に別のセル指定があります。')
    const selected = selectTimingProcess(result, process.layerId)
    result = { ...selected, logicalSheet: { ...selected.logicalSheet, events } }
  }
  return selectTimingProcess(result, active)
}
