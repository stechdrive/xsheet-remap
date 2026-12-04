import type { EditOperation } from 'celcodec/document'
import type { ExportTrackFrame } from '@xsheet-remap/core'

type Segment = {
  startFrame: number
  endFrame: number
  parameters: readonly { property: string; tag: string | undefined }[]
  curves: readonly { property: string; keys: readonly { frame: number; tag: string | undefined }[] }[]
}

/** Patch changed sheet keys into their original clip, retaining trimmed-out keys and carried starts. */
export function splitCelEdits(
  timelineId: string,
  layerId: string,
  clips: readonly Segment[],
  previous: ExportTrackFrame[],
  next: ExportTrackFrame[],
): EditOperation[] {
  const before = new Map(previous.map((key) => [key.frame, key.value]))
  const after = new Map(next.map((key) => [key.frame, key.value]))
  const changes = new Map<number, number[]>()
  for (const frame of new Set([...before.keys(), ...after.keys()])) {
    if (before.get(frame) === after.get(frame)) continue
    const owners = clips.flatMap((clip, index) => (frame >= clip.startFrame && frame < clip.endFrame ? [index] : []))
    if (owners.length !== 1) throw new Error('セル指定のコマが元クリップの範囲外、または複数区間に重なっています。')
    const frames = changes.get(owners[0]) ?? []
    frames.push(frame)
    changes.set(owners[0], frames)
  }
  return [...changes].map(([clipIndex, frames]) => {
    const clip = clips[clipIndex]
    const curve = clip.curves.find((item) => item.property === 'ImageCelName')
    const keys = new Map(curve?.keys.map((key) => [key.frame, key.tag || null]))
    if (!keys.size)
      keys.set(clip.startFrame, clip.parameters.find((item) => item.property === 'ImageCelName')?.tag || null)
    for (const frame of frames) {
      if (after.has(frame)) keys.set(frame, after.get(frame)!)
      else keys.delete(frame)
    }
    return {
      type: 'setCelKeys',
      timelineId,
      layerId,
      clipIndex,
      keys: [...keys].sort(([a], [b]) => a - b).map(([frame, value]) => ({ frame, value })),
    }
  })
}
