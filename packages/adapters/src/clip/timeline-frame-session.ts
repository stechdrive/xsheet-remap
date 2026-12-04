import initSqlJs from 'sql.js'
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url'
import { createFrameRenderer, type FrameRendererOptions, type FrameRenderOptions } from 'celcodec/render'
import type { TimelinePlayback } from 'celcodec/document'
import { codecMessage } from './material/celcodec'
import { openClipSession } from './session'
import { nativeId } from './celcodec-plan'

type OpenRequest = { type: 'open'; bytes: Uint8Array; timelineId?: string; projectId: string; cutId: string }
type FrameRequest = { frame: number; layers: FrameRenderOptions['layers'] }
export type TimelineFrameRequest =
  OpenRequest | ({ type: 'render' } & FrameRequest) | ({ type: 'keys'; count: number } & FrameRequest)
export type TimelinePixels = {
  type: 'frame'
  width: number
  height: number
  rgba: Uint8ClampedArray<ArrayBuffer>
  diagnostics: string[]
}
export type TimelineFrameReply =
  | { type: 'ready'; width: number; height: number }
  | { type: 'keys'; keys: string[] }
  | TimelinePixels
  | { type: 'error'; message: string }

export function timelineFrameSession(
  canvas: FrameRendererOptions['canvas'],
  send: (result: TimelineFrameReply, transfer?: Transferable[]) => void,
) {
  let renderer: ReturnType<typeof createFrameRenderer> | undefined
  let evaluation: TimelinePlayback | undefined
  let document: ReturnType<typeof openClipSession> | undefined
  let timelineId = ''
  const controller = new AbortController()
  // A single preceding state avoids hashing held cels over and over without retaining a scene for every frame.
  let previousState: string | undefined
  let previousKey = ''
  let localKey = 0
  async function handle(data: TimelineFrameRequest) {
    try {
      if (data.type === 'open') {
        const sql = await initSqlJs({ locateFile: () => wasmUrl })
        timelineId = data.timelineId ?? (await nativeId(data.projectId, 'timeline:' + data.cutId))
        controller.signal.throwIfAborted()
        document = openClipSession(sql, data.bytes, 'borrow')
        if (!document.document.timelines.some((time) => time.id === timelineId))
          throw new Error('このカットにはCLIPタイムラインがありません。')
        const { width, height } = document.document.canvas
        send({ type: 'ready', width, height })
        return
      }
      if (!document) throw new Error('タイムラインを読み込んでください。')
      const policy = { camera: 'document', layerKeyframes: 'document', layers: data.layers } as const
      if (data.type === 'keys') {
        if (!Number.isSafeInteger(data.count) || data.count < 1 || data.count > 64)
          throw new Error('プレビューの準備範囲が不正です。')
        // Each compiled playback charges the document's mixer budget. Release one before opening the other.
        renderer?.dispose()
        renderer = undefined
        evaluation ??= document.createPlayback(timelineId)
        const keys: string[] = []
        for (let i = 0; i < data.count; i++) {
          const frame = evaluation.evaluate(data.frame + i, policy)
          // A cel channel's numeric sample is its key ordinal. The tag and resolved layer identify
          // the drawing. Reassigning the same cel at a later key must reuse the same composition.
          const state = JSON.stringify(
            frame.layers.map((layer) => ({
              ...layer,
              channels: layer.channels.map((channel) =>
                channel.property === 'ImageCelName' &&
                channel.axis === undefined &&
                channel.sample.status === 'value'
                  ? { ...channel, sample: { status: 'value', tag: channel.sample.tag } }
                  : channel,
              ),
            })),
          )
          if (state !== previousState) {
            previousKey = globalThis.crypto?.subtle
              ? await nativeId('preview-evaluated-layers', state)
              : String(++localKey)
            previousState = state
          }
          keys.push(previousKey)
        }
        controller.signal.throwIfAborted()
        send({ type: 'keys', keys })
        return
      }
      evaluation?.dispose()
      evaluation = undefined
      renderer ??= createFrameRenderer(document, timelineId, { canvas, signal: controller.signal })
      const result = await renderer.render(data.frame, policy)
      controller.signal.throwIfAborted()
      const diagnostics = [
        ...new Set(
          result.diagnostics.map((d) => [d.layerId, codecMessage(d.code, d.data)].filter(Boolean).join(' ')),
        ),
      ]
      if (result.status !== 'rendered')
        throw new Error(diagnostics.join('、') || 'このフレームは合成できません。')
      const { width, height, rgba } = result.pixels
      send({ type: 'frame', width, height, rgba: rgba as Uint8ClampedArray<ArrayBuffer>, diagnostics }, [
        rgba.buffer as ArrayBuffer,
      ])
    } catch (error) {
      if (!controller.signal.aborted)
        send({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }
  return {
    handle,
    dispose() {
      controller.abort()
      evaluation?.dispose()
      renderer?.dispose()
      document?.dispose()
    },
  }
}
