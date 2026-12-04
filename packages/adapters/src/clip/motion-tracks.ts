import { ClipError } from 'celcodec'
import type { DocumentSession, TimelineView } from 'celcodec/document'
import type { ClipImportTimeline } from '@xsheet-remap/core'

export function readMotionTracks(
  session: DocumentSession,
  timeline: TimelineView,
): ClipImportTimeline['motionTracks'] {
  return timeline.tracks.map((track) => {
    const identity = { id: track.id, uuid: track.uuid, kind: track.kind, layerId: track.layerId }
    if (!track.primary && !track.secondary) return { ...identity, clips: [] }
    try {
      const source = session.readKeyframes(track.id, track.primary ? 'primary' : 'secondary')
      return {
        ...identity,
        clips: source.clips.map((clip) => ({
          start: clip.startFrame,
          end: clip.endFrame,
          curves: clip.curves
            .filter((curve) => curve.keys.length && curve.property !== 'ImageCelName')
            .map((curve) => ({
              property: curve.property,
              axis: curve.axis,
              unit: curve.unit,
              keys: curve.keys.map(({ frame, value, interpolation }) => ({ frame, value, interpolation })),
            })),
        })),
      }
    } catch (error) {
      if (!(error instanceof ClipError) || ['resource-limit', 'cancelled'].includes(error.diagnostic.kind))
        throw error
      return { ...identity, clips: [], warning: error.diagnostic.code }
    }
  })
}
