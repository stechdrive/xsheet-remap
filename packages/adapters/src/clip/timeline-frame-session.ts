import initSqlJs from 'sql.js'
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url'
import { createFrameRenderer, type FrameRendererOptions, type FrameRenderOptions } from 'celcodec/render'
import { codecMessage } from './material/celcodec'
import { openClipSession } from './session'
import { nativeId } from './celcodec-plan'

type OpenRequest = { type: 'open'; bytes: Uint8Array; timelineId?: string; projectId: string; cutId: string }
type RenderRequest = { type: 'render'; frame: number; layers: FrameRenderOptions['layers'] }
export type TimelineFrameRequest = OpenRequest | RenderRequest

export function timelineFrameSession(
  canvas: FrameRendererOptions['canvas'],
  send: (result: object, transfer?: Transferable[]) => void,
) {
  let renderer: ReturnType<typeof createFrameRenderer> | undefined
  let document: ReturnType<typeof openClipSession> | undefined
  const controller = new AbortController()
  async function handle(data: TimelineFrameRequest) {
    try {
      if (data.type === 'open') {
        const sql = await initSqlJs({ locateFile: () => wasmUrl })
        const id = data.timelineId ?? (await nativeId(data.projectId, 'timeline:' + data.cutId))
        controller.signal.throwIfAborted()
        document = openClipSession(sql, data.bytes, 'borrow')
        if (!document.document.timelines.some((time) => time.id === id))
          throw new Error('このカットにはCLIPタイムラインがありません。')
        renderer = createFrameRenderer(document, id, { canvas, signal: controller.signal })
        send({ type: 'ready' })
        return
      }
      if (!renderer) throw new Error('タイムラインを読み込んでください。')
      const result = await renderer.render(data.frame, {
        camera: 'document',
        layerKeyframes: 'document',
        layers: data.layers,
      })
      controller.signal.throwIfAborted()
      const diagnostics = [
        ...new Set(
          result.diagnostics.map((d) => [d.layerId, codecMessage(d.code, d.data)].filter(Boolean).join(' ')),
        ),
      ]
      if (result.status !== 'rendered') throw new Error(diagnostics.join('、') || 'このフレームは合成できません。')
      const { width, height, rgba } = result.pixels
      send({ type: 'frame', width, height, rgba, diagnostics, frame: data.frame }, [rgba.buffer as ArrayBuffer])
    } catch (error) {
      if (!controller.signal.aborted)
        send({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }
  return {
    handle,
    dispose() {
      controller.abort()
      renderer?.dispose()
      document?.dispose()
    },
  }
}
