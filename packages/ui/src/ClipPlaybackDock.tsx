import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useClipPreviewWindow } from './useClipPreviewWindow'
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
  visible,
  restoreDock,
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
  visible: boolean
  restoreDock: () => void
}) {
  const [camera, setCamera] = useState(false)
  const slot = useRef<HTMLDivElement>(null)
  const { host, displayWindow, detached, toggle, notice } = useClipPreviewWindow(slot, restoreDock)
  const cutId = document.activeCutId
  return (
    <>
      <div className="clipPreviewSlot" ref={slot} hidden={detached || !visible} />
      {(visible || detached) &&
        createPortal(
          <section className="clipPlaybackDock" aria-label="合成プレビュー">
            <header>
              <strong>合成プレビュー</strong>
              <button type="button" onClick={toggle}>
                {detached ? 'シートに戻す' : '別ウィンドウで開く'}
              </button>
              <button onClick={close} aria-label="合成プレビューを閉じる">
                ×
              </button>
            </header>
            {notice && <small role="status">{notice}</small>}
            <ClipTimelinePreview
              document={document}
              role={role}
              project={project}
              store={store}
              displayWindow={displayWindow}
            />
            <div className="clipTimelineControls">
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
              <ClipCameraTransfer
                project={project}
                cutId={cutId}
                onChange={change}
                close={() => setCamera(false)}
              />
            )}
          </section>,
          host,
        )}
    </>
  )
}
