import { useEffect, useState, useSyncExternalStore } from 'react'
import type { CutGroupProjectDocument, CutProject, SheetTimingRole } from '@xsheet-remap/core'
import { ClipTimelinePreview } from './ClipTimelinePreview'
import { ClipCameraTransfer } from './ClipCameraTransfer'
import type { AudioPlayheadStore } from './audioPlayheadStore'

export default function ClipPlaybackDock({
  document,
  project,
  role,
  setRole,
  store,
  raw,
  setRaw,
  bands,
  setBands,
  disabled,
  change,
  close,
}: {
  document: CutGroupProjectDocument
  project: CutProject
  role: SheetTimingRole
  setRole: (r: SheetTimingRole) => void
  store: AudioPlayheadStore
  raw: boolean
  setRaw: (b: boolean) => void
  bands: boolean
  setBands: (b: boolean) => void
  disabled: boolean
  change: (p: CutProject) => void
  close: () => void
}) {
  const [started, setStarted] = useState<{ project: CutProject; role: SheetTimingRole; frame: number } | null>(null),
    [loop, setLoop] = useState(true),
    [camera, setCamera] = useState(false)
  const cutId = document.activeCutId,
    origin = project.logicalSheet.frameOrigin,
    count = project.logicalSheet.durationFrames,
    fps = project.logicalSheet.fps
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const frame = snapshot.cutId === cutId ? snapshot.frame : origin
  const playing = started?.project === project && started.role === role
  const stop = () => setStarted(null)
  useEffect(() => {
    if (!playing || !started) return
    let handle = 0
    const base = started.frame >= origin + count - 1 || started.frame < origin ? 0 : started.frame - origin
    let publishing = false
    const release = store.subscribe(() => {
      if (!publishing) stop()
    })
    const publish = (frame: number) => {
      publishing = true
      try {
        store.publish({ cutId, frame })
      } finally {
        publishing = false
      }
    }
    const start = performance.now()
    const tick = (now: number) => {
      const elapsed = base + Math.floor(((now - start) * fps) / 1000)
      if (elapsed >= count && !loop) {
        publish(origin + count - 1)
        stop()
        return
      }
      publish(origin + (elapsed % count))
      handle = requestAnimationFrame(tick)
    }
    handle = requestAnimationFrame(tick)
    return () => {
      release()
      cancelAnimationFrame(handle)
    }
  }, [playing, started, cutId, count, fps, origin, loop, store])
  function seek(next: number) {
    stop()
    store.publish({
      cutId,
      frame: Math.min(
        origin + count + project.logicalSheet.workRange.postRollFrames - 1,
        Math.max(origin - project.logicalSheet.workRange.preRollFrames, next),
      ),
    })
  }
  return (
    <section className="clipPlaybackDock" aria-label="合成プレビュー">
      <header>
        <strong>合成プレビュー</strong>
        <button onClick={close} aria-label="合成プレビューを閉じる">
          ×
        </button>
      </header>
      <ClipTimelinePreview document={document} role={role} playing={playing} frame={frame - origin} />
      <div className="clipTimelineControls">
        <button onClick={() => seek(frame - 1)}>前コマ</button>
        <button onClick={() => setStarted(playing ? null : { project, role, frame })}>
          {playing ? '停止' : '再生'}
        </button>
        <button onClick={() => seek(frame + 1)}>次コマ</button>
        <label>
          <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} />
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
        <select
          aria-label="プレビューする欄"
          value={role}
          onChange={(e) => setRole(e.target.value as SheetTimingRole)}
        >
          <option value="action">ACTION</option>
          <option value="cell">CEL</option>
        </select>
      </div>
      <div className="clipTimelineControls">
        <button aria-pressed={raw} onClick={() => setRaw(!raw)}>
          {raw ? '紙シート' : '全トラック'}
        </button>
        <label>
          <input type="checkbox" checked={bands} onChange={(e) => setBands(e.target.checked)} />
          修正素材の帯
        </label>
        <button disabled={disabled} onClick={() => setCamera(!camera)}>
          撮影指示を読み込む…
        </button>
      </div>
      {camera && !disabled && (
        <ClipCameraTransfer project={project} cutId={cutId} onChange={change} close={() => setCamera(false)} />
      )}
    </section>
  )
}
