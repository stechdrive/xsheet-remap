import { useEffect, useId, useRef, useState, type SyntheticEvent } from 'react'
import { createPortal } from 'react-dom'
import type { NormalizedRect } from '@xsheet-remap/core'

/** The editor host is a sibling of the painted sheet. The original header anchors the
 * control even when the recovery code moves into MEMO. */
export function SheetQrWarning({ host, header, warning }: { host: HTMLElement; header: NormalizedRect; warning?: string }) {
  const id = useId(), root = useRef<HTMLDivElement>(null)
  const [message, setMessage] = useState(warning), [open, setOpen] = useState(false)
  useEffect(() => {
    const editor = host.ownerDocument.activeElement
    const update = () => { setMessage(warning); setOpen(false) }
    // Some metadata controls write through on each keystroke, including IME drafts.
    if (editor?.matches('textarea, input:not([type]), input[type=text], input[type=number], [contenteditable=true]')) {
      editor.addEventListener('blur', update, { once: true })
      return () => editor.removeEventListener('blur', update)
    }
    update()
  }, [host, warning])
  useEffect(() => {
    if (!open) return
    const dismiss = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    host.ownerDocument.addEventListener('pointerdown', dismiss, true)
    return () => host.ownerDocument.removeEventListener('pointerdown', dismiss, true)
  }, [host, open])
  if (!message) return null
  const stop = (event: SyntheticEvent) => event.stopPropagation()
  return createPortal(<div ref={root} className="sheetQrWarning"
    style={{ right: (1 - header.x - header.w) * 100 + '%', top: (header.y + header.h * 1.25) * 100 + '%' }}
    onPointerDown={stop} onPointerUp={stop} onPointerMove={stop} onClick={stop} onDoubleClick={stop} onContextMenu={stop}
    onPointerEnter={event => { if (event.pointerType === 'mouse') setOpen(true) }}
    onPointerLeave={event => { if (event.pointerType === 'mouse') setOpen(false) }}>
    <button type="button" aria-label="QRの復元情報を確認" aria-describedby={open ? id : undefined}
      onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onClick={() => setOpen(true)}
      onKeyDown={event => { if (event.key === 'Escape') { setOpen(false); event.stopPropagation() } }}>
      <span aria-hidden="true">⚠︎</span>
    </button>
    {open && <span className="sheetQrWarningDetails" id={id} role="tooltip">{message}</span>}
  </div>, host)
}
