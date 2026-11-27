import type { ClipImportTrackLabel, ClipTrackLabel, ExportTrackFrame } from '@xsheet-remap/core'
import { ClipError } from 'celcodec'
import type { DocumentSession, EditOperation, LabelView, TrackView } from 'celcodec/document'
import { check } from './binary'

function tickKind(label: LabelView): ClipTrackLabel['kind'] | undefined {
  if (label.name || label.length !== null) return undefined
  if (label.type === 1) return 'inbetween'
  if (label.type === 2) return 'reverse'
  return undefined
}

/** readCelTrack also emits the carried exposure at a trimmed clip boundary. */
function explicitNamedFrames(session: DocumentSession, track: TrackView): Set<number> {
  const frames = new Set<number>()
  const source = session.readKeyframes(track.id, track.primary ? 'primary' : 'secondary')
  for (const clip of source.clips) {
    const curve = clip.curves.find(item => item.property === 'ImageCelName')
    if (!curve?.keys.length && clip.parameters.some(item => item.property === 'ImageCelName' && item.tag))
      frames.add(Math.round(clip.startFrame))
    for (const key of curve?.keys ?? []) {
      if (key.tag && key.frame >= clip.startFrame && key.frame < clip.endFrame) frames.add(Math.round(key.frame))
    }
  }
  return frames
}

export function readSheetTrackLabels(session: DocumentSession, track: TrackView, startFrame: number, frames: ExportTrackFrame[]): ClipImportTrackLabel[] {
  if (!track.labels.length) return []
  const byFrame = new Map<number, ClipTrackLabel['kind'] | undefined>()
  for (const label of track.labels) {
    const frame = label.frame - startFrame
    if (Number.isSafeInteger(frame)) byFrame.set(frame, byFrame.has(frame) ? undefined : tickKind(label))
  }
  const named = new Set(frames.filter(key => key.value !== null && byFrame.get(key.frame)).map(key => key.frame))
  let explicit = named
  if (named.size) {
    try {
      explicit = explicitNamedFrames(session, track)
    } catch (error) {
      if (!(error instanceof ClipError) || ['resource-limit', 'cancelled'].includes(error.diagnostic.kind)) throw error
      // An opaque auxiliary curve must not hide the readable cell track. Prefer its named entries.
    }
  }
  const labels: ClipImportTrackLabel[] = []
  for (const [frame, kind] of byFrame) {
    if (kind) labels.push(named.has(frame) && !explicit.has(frame) ? { frame, kind, coversHeldCel: true } : { frame, kind })
  }
  return labels.sort((a, b) => a.frame - b.frame)
}

/** Only remove ticks this sheet imported, or all managed ticks when re-registering a template. */
export function appendTrackLabelEdits(edits: EditOperation[], timelineId: string, layerId: string, startFrame: number,
  track: TrackView | undefined, desired: readonly ClipTrackLabel[], managedFrames?: ReadonlySet<number>): void {
  const pending = new Map(desired.map(label => [label.frame, label.kind]))
  check(pending.size === desired.length, '同じコマに複数の中割記号があります。')
  const occupied = new Set<number>()
  for (const label of track?.labels ?? []) {
    const frame = label.frame - startFrame
    const kind = tickKind(label)
    if (pending.has(frame) || occupied.has(frame)) {
      if (!kind || occupied.has(frame)) throw new ClipError('UNSUPPORTED_LABEL_COLLISION')
      occupied.add(frame)
      if (kind === pending.get(frame)) pending.delete(frame)
    } else if (kind && Number.isSafeInteger(frame) && (!managedFrames || managedFrames.has(frame))) {
      edits.push({ type: 'removeTrackLabel', trackId: track!.id, labelId: label.id })
    }
  }
  for (const [frame, kind] of [...pending].sort(([a], [b]) => a - b))
    edits.push({ type: 'setTrackLabel', timelineId, layerId, frame, kind })
}
