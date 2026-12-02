import { useId } from 'react'
import { useModalDialogKeyboardBoundary } from './useModalDialogKeyboardBoundary'

export function ProjectPathWarningDialog({ message, onClose }: { message: string; onClose: () => void }) {
  const ref = useModalDialogKeyboardBoundary<HTMLDivElement>(onClose)
  const title = useId(), description = useId()
  return <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={title} aria-describedby={description}
    className="assetQuickPreviewBackdrop exportSettingsBackdrop">
    <section className="timingExportDialog">
      <header><strong id={title}>素材ファイルの確認</strong></header>
      <div className="timingExportDialogBody"><p className="projectPathWarning" id={description}>{message}</p></div>
      <footer><button type="button" className="primary" onClick={onClose}>閉じる</button></footer>
    </section>
  </div>
}
