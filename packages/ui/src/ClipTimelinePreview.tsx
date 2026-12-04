import { useEffect, useRef, useState } from 'react'
import { buildClipPreviewPlan, type CutGroupProjectDocument, type SheetTimingRole } from '@xsheet-remap/core'
import { createTimelineFrameWorker, generateClipFile } from '@xsheet-remap/adapters'
import { loadClipImages } from './clipExportImages'

type Request = { frame: number; playing: boolean }
export function ClipTimelinePreview({
  document,
  role,
  frame,
  playing,
}: { document: CutGroupProjectDocument; role: SheetTimingRole } & Request) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const demand = useRef<Request>({ frame, playing })
  const schedule = useRef<() => void>(() => {})
  const [message, setMessage] = useState('')
  const [render, setRender] = useState<{
    document: CutGroupProjectDocument
    role: SheetTimingRole
    frame: number
  } | null>(null)
  const drawn = render?.document === document && render.role === role ? render.frame : null
  useEffect(() => {
    demand.current = { frame, playing }
    schedule.current()
  }, [frame, playing])
  useEffect(() => {
    const controller = new AbortController()
    let worker: Awaited<ReturnType<typeof createTimelineFrameWorker>> | undefined,
      ready = false,
      busy = false,
      last = ''
    const state = document.clipDocument!
    const showError = (error: unknown) => {
      if (!controller.signal.aborted) {
        setRender(null)
        setMessage(error instanceof Error ? error.message : String(error))
      }
    }
    const nodes = new Map(state.nodes.map((n) => [n.id, n.name]))
    function request() {
      if (!ready || busy || !worker) return
      const current = demand.current
      const signature = JSON.stringify(current)
      if (signature === last) return
      last = signature
      busy = true
      const layers = state.nodes.flatMap((n) => {
        if (!n.animationControl || !n.previewPolicy || n.previewPolicy === 'document') return []
        const value = n.previewPolicy === 'playback' ? (current.playing ? 'apply' : 'ignore') : n.previewPolicy
        return [{ layerId: n.id, [n.animationControl === 'camera' ? 'camera' : 'layerKeyframes']: value }]
      })
      worker.postMessage({ type: 'render', frame: current.frame, layers })
    }
    schedule.current = request

    async function open() {
      const cutId = document.activeCutId
      const { plan, warnings } = buildClipPreviewPlan(document, role)
      const images = await loadClipImages(document, plan, controller.signal)
      const result = await generateClipFile(
        { plan, canvas: state.canvas, images, fit: 'crop' },
        undefined,
        controller.signal,
      )
      controller.signal.throwIfAborted()
      worker = await createTimelineFrameWorker(controller.signal)
      controller.signal.throwIfAborted()
      if ('onerror' in worker)
        worker.onerror = (event) => {
          ready = false
          setRender(null)
          setMessage(event.message || 'プレビューを開けませんでした。')
        }
      worker.onmessage = ({ data }) => {
        if (controller.signal.aborted) return
        if (data.type === 'ready') {
          ready = true
          request()
          return
        }
        busy = false
        if (data.type === 'error') {
          setRender(null)
          setMessage(String(data.message).replace(/[a-f0-9]{32}/g, (id) => nodes.get(id) ?? id))
        } else {
          const surface = canvas.current
          if (surface && (demand.current.playing || last === JSON.stringify(demand.current))) {
            if (surface.width !== data.width) surface.width = data.width
            if (surface.height !== data.height) surface.height = data.height
            surface
              .getContext('2d')
              ?.putImageData(
                new ImageData(
                  new Uint8ClampedArray(data.rgba.buffer, data.rgba.byteOffset, data.rgba.byteLength),
                  data.width,
                  data.height,
                ),
                0,
                0,
              )
            setRender({ document, role, frame: data.frame })
            setMessage(
              [...warnings, ...data.diagnostics]
                .map((message: string) => message.replace(/[a-f0-9]{32}/g, (id) => nodes.get(id) ?? id))
                .join('、'),
            )
          }
        }
        request()
      }
      worker.postMessage(
        {
          type: 'open',
          bytes: result.bytes,
          cutId,
          projectId: document.projectId,
          timelineId: state.timelineIds?.[cutId],
        },
        [result.bytes.buffer],
      )
    }
    void open().catch(showError)
    return () => {
      controller.abort()
      schedule.current = () => {}
    }
  }, [document, role])
  return (
    <div className="clipComposite">
      <canvas
        ref={canvas}
        hidden={drawn === null || (!playing && drawn !== frame)}
        aria-label="タイムラインの合成結果"
        data-rendered-frame={drawn ?? undefined}
      />
      {message && <small role="status">{message}</small>}
    </div>
  )
}
