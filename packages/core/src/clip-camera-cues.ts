import type { CutProject, CameraInstructionPoint } from './types'
import { addTimelineLane, createTimedRangeCue, timedRangeLaneIds, updateTimedRangeCue } from './timed-range'
import { logicalSheetDisplayFrameEnd, logicalSheetDisplayFrameStart } from './logical-sheet'
import { clipNodePath } from './clip-document'

const properties: Record<string, string> = {
  ImagePosition: '位置',
  ImageCenter: '回転中心',
  ImageScale: '倍率',
  ImageAspectScale: '軸倍率',
  ImageRotation: '回転',
  Opacity: '不透明度',
  MaskPosition: 'マスク位置',
  MaskScale: 'マスク倍率',
  MaskRotation: 'マスク回転',
  MaskCenter: 'マスク中心',
  MaskAspectScale: 'マスク軸倍率',
}
export function cameraCueCandidates(project: CutProject, cutId: string) {
  const doc = project.clipDocument
  const time = doc?.sourceTimelines?.find((t) => t.id === doc.timelineIds?.[cutId])
  if (!doc || !time) return []
  return (time.motionTracks ?? []).flatMap((track) =>
    track.clips.flatMap((clip, index) =>
      clip.curves.flatMap((curve) => {
        if (!properties[curve.property]) return []
        const keys = curve.keys.filter((k) => k.frame >= clip.start && k.frame < clip.end)
        if (!keys.length) return []
        const node = doc.nodes.find((n) => n.id === track.layerId)
        if (!node) return []
        const isCamera = node.animationControl === 'camera'
        const unit =
          { pixels: 'px', percent: '%', degrees: '°' }[curve.unit as 'pixels' | 'percent' | 'degrees'] ?? ''
        const name =
          (isCamera && curve.property === 'ImageScale' ? '枠倍率' : properties[curve.property]) + (curve.axis ?? '')
        const label =
          node.name + ' ' + name + ' ' + keys[0].value + (keys.length > 1 ? '→' + keys.at(-1)!.value : '') + unit
        return [
          {
            id: JSON.stringify([time.id, track.uuid, index, curve.property, curve.axis]),
            isCamera,
            label,
            path: clipNodePath(doc, node.id),
            keys,
            unit,
          },
        ]
      }),
    ),
  )
}

export function transferCameraCues(
  project: CutProject,
  cutId: string,
  selected: ReadonlyMap<string, string>,
): CutProject {
  const origin = project.logicalSheet.frameOrigin,
    low = logicalSheetDisplayFrameStart(project.logicalSheet),
    high = logicalSheetDisplayFrameEnd(project.logicalSheet)
  let result = project
  for (const item of cameraCueCandidates(project, cutId)) {
    if (!selected.has(item.id)) continue
    const start = Math.max(low, origin + Math.floor(item.keys[0].frame))
    const end = Math.min(high, origin + Math.ceil(item.keys.at(-1)!.frame))
    if (start > end) continue
    const points = new Map<number, CameraInstructionPoint>()
    for (const key of item.keys) {
      const frame = Math.floor(key.frame) + origin
      if (frame < start || frame > end) continue
      const label = String(key.value) + item.unit
      points.set(frame, {
        frameOffset: frame - start,
        role: frame === start ? 'start' : frame === end ? 'end' : 'intermediate',
        pointId: 'k' + frame,
        label: points.has(frame) ? points.get(frame)!.label + '／' + label : label,
      })
    }
    const old = result.timedRangeCues.find((cue) => cue.clipMotionSource === item.id)
    const label = selected.get(item.id)?.trim() || old?.label || item.label
    const camera = { shape: 'range' as const, points: [...points.values()] }
    let laneId =
      old?.laneId ??
      timedRangeLaneIds(result, 'camera').find(
        (id) =>
          !result.timedRangeCues.some(
            (cue) => cue.role === 'camera' && cue.laneId === id && cue.frameStart <= end && cue.frameEnd >= start,
          ),
      )
    if (!laneId) {
      const added = addTimelineLane(result, { role: 'camera' })
      result = added.project
      laneId = added.lane.laneId
    }
    const input = { frameStart: start, frameEnd: end, camera, laneId, label }
    if (old) result = updateTimedRangeCue(result, old.cueId, input)
    else {
      const created = createTimedRangeCue(result, { ...input, role: 'camera', source: 'import' })
      result = {
        ...created.project,
        timedRangeCues: created.project.timedRangeCues.map((cue) =>
          cue.cueId === created.cue.cueId ? { ...cue, clipMotionSource: item.id } : cue,
        ),
      }
    }
  }
  return result
}
