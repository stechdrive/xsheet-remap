import { buildClipPreviewPlan, type CutGroupProjectDocument, type SheetTimingRole } from '@xsheet-remap/core'
import { generateClipFile, openTimelineFrameReader } from '@xsheet-remap/adapters'
import { loadClipImages } from './clipExportImages'
import { MAX_PREVIEW_FRAMES, previewScene, type ClipPlaybackCache } from './clipPlaybackCache'

export async function openClipPlayback(
  document: CutGroupProjectDocument,
  role: SheetTimingRole,
  cache: ClipPlaybackCache,
  signal: AbortSignal,
) {
  const state = document.clipDocument!
  const cutId = document.activeCutId
  const { plan, warnings } = buildClipPreviewPlan(document, role)
  const images = await loadClipImages(document, plan, signal)
  const scene = await previewScene(document, images, signal)
  signal.throwIfAborted()
  const result = await generateClipFile(
    { plan, canvas: state.canvas, images, fit: 'crop' },
    undefined,
    signal,
  )
  signal.throwIfAborted()
  const reader = await openTimelineFrameReader(
    { bytes: result.bytes, cutId, projectId: document.projectId, timelineId: state.timelineIds?.[cutId] },
    signal,
  )
  signal.throwIfAborted()
  cache.select(scene)
  const policies = (playing: boolean) =>
    state.nodes.flatMap((node) => {
      if (!node.animationControl || !node.previewPolicy || node.previewPolicy === 'document') return []
      const value = node.previewPolicy === 'playback' ? (playing ? 'apply' : 'ignore') : node.previewPolicy
      return [{ layerId: node.id, [node.animationControl === 'camera' ? 'camera' : 'layerKeyframes']: value }]
    })
  const stillLayers = policies(false),
    playLayers = policies(true)
  const stillKeys = new Map<number, string>()
  const playKeys =
    JSON.stringify(stillLayers) === JSON.stringify(playLayers) ? stillKeys : new Map<number, string>()
  return {
    width: reader.width,
    height: reader.height,
    warnings,
    async keys(first: number, count: number, playing: boolean, check: () => void) {
      if (count < 1 || count > MAX_PREVIEW_FRAMES) throw new Error('再生範囲を24,000コマ以内にしてください。')
      const known = playing ? playKeys : stillKeys
      const sequence: string[] = []
      for (let i = 0; i < count;) {
        check()
        const frame = first + i,
          cached = known.get(frame)
        if (cached !== undefined) {
          sequence.push(cached)
          i++
          continue
        }
        let n = 1
        while (n < 64 && i + n < count && !known.has(frame + n)) n++
        const keys = await reader.keys(frame, n, playing ? playLayers : stillLayers)
        check()
        for (const [j, key] of keys.entries()) known.set(frame + j, key)
        while (known.size > MAX_PREVIEW_FRAMES + 64) known.delete(known.keys().next().value!)
        sequence.push(...keys)
        i += n
      }
      return sequence
    },
    render: (frame: number, playing: boolean) => reader.render(frame, playing ? playLayers : stillLayers),
  }
}
