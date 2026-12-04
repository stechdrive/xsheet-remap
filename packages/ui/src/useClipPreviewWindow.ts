import { useLayoutEffect, useState, type RefObject } from 'react'
import previewStyles from './styles/clip-playback.css?inline'

/** Adopt one mounted preview (and canvas) into the user's chosen window. */
export function useClipPreviewWindow(slot: RefObject<HTMLDivElement | null>, onDock: () => void) {
  const [host] = useState(() => document.createElement('div'))
  const [popup, setPopup] = useState<Window | null>(null)
  const [notice, setNotice] = useState('')
  useLayoutEffect(() => {
    const dock = slot.current!
    if (!popup) {
      dock.append(host)
      return () => host.remove()
    }
    const restore = () => {
      dock.append(host)
      setPopup(null)
      onDock()
    }
    const close = () => popup.close()
    popup.document.body.append(host)
    // Some hosts close the child without dispatching pagehide (for example, a discarded tab).
    const closedCheck = window.setInterval(() => {
      if (popup.closed) restore()
    }, 500)
    popup.addEventListener('pagehide', restore)
    window.addEventListener('pagehide', close)
    return () => {
      window.clearInterval(closedCheck)
      popup.removeEventListener('pagehide', restore)
      window.removeEventListener('pagehide', close)
      dock.append(host)
      if (!popup.closed) popup.close()
    }
  }, [host, onDock, popup, slot])
  function toggle() {
    setNotice('')
    if (popup) {
      setPopup(null)
      onDock()
      return
    }
    let child: Window | null = null
    try {
      child = window.open('', '_blank', 'popup=yes,width=820,height=640,resizable=yes,scrollbars=yes')
      if (!child || child.closed) throw new Error()
      const target = child.document
      target.title = '合成プレビュー | Xsheet Remap'
      target.documentElement.lang = document.documentElement.lang || 'ja'
      const viewport = target.createElement('meta')
      viewport.name = 'viewport'
      viewport.content = 'width=device-width, initial-scale=1'
      const style = target.createElement('style')
      style.textContent = previewStyles
      target.head.append(viewport, style)
      target.body.className = 'clipPreviewWindow'
      setPopup(child)
    } catch {
      child?.close()
      setNotice('別ウィンドウを開けませんでした。ブラウザのポップアップ許可を確認してください。')
    }
  }
  return { host, displayWindow: popup ?? window, detached: !!popup, toggle, notice }
}
