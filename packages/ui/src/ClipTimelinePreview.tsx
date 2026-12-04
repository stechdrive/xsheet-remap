import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { CutGroupProjectDocument, CutProject, SheetTimingRole } from '@xsheet-remap/core'
import type { AudioPlayheadStore } from './audioPlayheadStore'
import { ClipPlaybackCache } from './clipPlaybackCache'
import { connectClipPlayback, type PlaybackPhase } from './clipPlaybackController'

export function ClipTimelinePreview({
  document,
  role,
  project,
  store,
  displayWindow,
}: {
  document: CutGroupProjectDocument
  role: SheetTimingRole
  project: CutProject
  store: AudioPlayheadStore
  displayWindow: Window
}) {
  const surface = useRef<HTMLCanvasElement>(null)
  const controls = useRef<ReturnType<typeof connectClipPlayback> | null>(null)
  const [cache] = useState(() => new ClipPlaybackCache())
  const [status, setStatus] = useState<{ phase: PlaybackPhase; message: string }>({
    phase: 'stopped',
    message: '',
  })
  const [diagnostics, setDiagnostics] = useState('')
  const [first, setFirst] = useState<number | null>(null),
    [last, setLast] = useState<number | null>(null)
  const [zoom, setZoom] = useState(0)
  const size = document.clipDocument!.canvas
  const loop = useRef(true)
  const head = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const { frameOrigin: origin, durationFrames: count, fps, workRange } = project.logicalSheet
  const frame = head.cutId === document.activeCutId ? head.frame : origin
  const end = origin + count - 1
  useEffect(() => () => cache.clear(), [cache])
  useEffect(() => {
    const connection = connectClipPlayback({
      document,
      role,
      origin,
      count,
      fps,
      store,
      cache,
      surface: surface.current!,
      loop: () => loop.current,
      status: (phase, message) => setStatus({ phase, message }),
      diagnostics: setDiagnostics,
    })
    controls.current = connection
    return () => {
      connection.dispose()
      controls.current = null
    }
  }, [document, role, origin, count, fps, store, cache])
  useEffect(() => {
    controls.current?.setDisplayWindow(displayWindow)
  }, [displayWindow])
  function seek(next: number) {
    controls.current?.stop()
    store.publish({
      cutId: document.activeCutId,
      frame: Math.min(end + workRange.postRollFrames, Math.max(origin - workRange.preRollFrames, next)),
    })
  }
  return (
    <>
      <div className="clipComposite" data-playback-state={status.phase}>
        <div className="clipCanvasViewport">
          <canvas
            ref={surface}
            hidden
            aria-label="タイムラインの合成結果"
            style={
              zoom ? { width: size.width * zoom, height: size.height * zoom, maxHeight: 'none' } : undefined
            }
          />
        </div>
        {status.message && <small role="status">{status.message}</small>}
        {diagnostics && <small role="status">{diagnostics}</small>}
      </div>
      <div className="clipTimelineControls">
        <button onClick={() => seek(frame - 1)}>前コマ</button>
        <button onClick={() => controls.current?.toggle(first ?? origin, last ?? end)}>
          {status.phase === 'stopped' ? '再生' : '停止'}
        </button>
        <button onClick={() => seek(frame + 1)}>次コマ</button>
        <label>
          <input
            type="checkbox"
            defaultChecked
            onChange={(e) => {
              loop.current = e.target.checked
            }}
          />
          ループ
        </label>
        <label>
          <input
            type="number"
            aria-label="プレビューのコマ"
            value={frame}
            onChange={(e) => {
              if (Number.isSafeInteger(e.target.valueAsNumber)) seek(e.target.valueAsNumber)
            }}
          />
          コマ
        </label>
      </div>
      <label className="clipPreviewZoom">
        表示倍率
        <select
          aria-label="プレビューの表示倍率"
          value={zoom}
          onChange={(event) => setZoom(Number(event.target.value))}
        >
          <option value={0}>全体表示</option>
          {[0.25, 0.5, 1, 2, 4].map((scale) => (
            <option key={scale} value={scale}>
              {scale * 100}%
            </option>
          ))}
        </select>
      </label>
      <details>
        <summary>再生範囲</summary>
        <div className="clipTimelineControls">
          <label>
            開始
            <input
              type="number"
              aria-label="再生開始コマ"
              min={origin}
              max={end}
              value={first ?? ''}
              placeholder={String(origin)}
              onChange={(e) => {
                controls.current?.stop()
                setFirst(Number.isSafeInteger(e.target.valueAsNumber) ? e.target.valueAsNumber : null)
              }}
            />
          </label>
          <label>
            終了
            <input
              type="number"
              aria-label="再生終了コマ"
              min={origin}
              max={end}
              value={last ?? ''}
              placeholder={String(end)}
              onChange={(e) => {
                controls.current?.stop()
                setLast(Number.isSafeInteger(e.target.valueAsNumber) ? e.target.valueAsNumber : null)
              }}
            />
          </label>
        </div>
      </details>
    </>
  )
}
