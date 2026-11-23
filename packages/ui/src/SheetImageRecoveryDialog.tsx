import { useEffect, useRef, useState } from 'react'
import { createSheetImageRecoveryWorker, MAX_SCAN_PIXELS, openImageSheetPackets, type OpenedSheetLink } from '@xsheet-remap/adapters'
import { useModalDialogKeyboardBoundary } from './useModalDialogKeyboardBoundary'

async function decodeFile(file: File, worker: Worker, signal: AbortSignal): Promise<Uint8Array> {
  const url = URL.createObjectURL(file), img = new Image()
  try {
    img.src = url
    await img.decode()
    signal.throwIfAborted()
    const width = img.naturalWidth, height = img.naturalHeight
    if (!width || !height || width * height > MAX_SCAN_PIXELS)
      throw new Error('画像が大きすぎます。復元欄を含む範囲に切り抜いてください。')
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('画像を読み込めませんでした。')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(img, 0, 0)
    const pixels = ctx.getImageData(0, 0, width, height)
    canvas.width = canvas.height = 0
    return await new Promise<Uint8Array>((resolve, reject) => {
      const abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
      worker.onmessage = (event: MessageEvent<{ packet?: Uint8Array; error?: string }>) => {
        signal.removeEventListener('abort', abort)
        if (event.data.packet) resolve(event.data.packet)
        else reject(new Error(event.data.error))
      }
      worker.onerror = () => {
        signal.removeEventListener('abort', abort)
        reject(new Error('画像の読み取り処理を開始できませんでした。'))
      }
      worker.postMessage(pixels, [pixels.data.buffer])
    })
  } finally { URL.revokeObjectURL(url) }
}

export function SheetImageRecoveryDialog({ onClose, onRecovered }: {
  onClose: () => void
  onRecovered: (result: OpenedSheetLink, stillCurrent: () => boolean) => Promise<boolean>
}) {
  const input = useRef<HTMLInputElement>(null), camera = useRef<HTMLInputElement>(null)
  const task = useRef<AbortController | null>(null)
  const [status, setStatus] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const dialog = useModalDialogKeyboardBoundary<HTMLDivElement>(onClose)
  useEffect(() => () => { task.current?.abort() }, [])

  async function recover(files: File[]) {
    if (!files.length || task.current) return
    if (files.length > 32) { setError('同時に選べる画像は32枚までです。'); return }
    const current = new AbortController()
    task.current = current
    setBusy(true)
    setError('')
    let worker: Worker | undefined, fileName = ''
    try {
      worker = createSheetImageRecoveryWorker()
      const packets = []
      for (const [index, file] of files.entries()) {
        fileName = file.name
        setStatus(`読み取り中（${index + 1} / ${files.length}） ${fileName}`)
        packets.push(await decodeFile(file, worker, current.signal))
      }
      fileName = ''
      let storage: Storage | undefined
      try { storage = window.localStorage } catch { /* Selected pages can still be joined in memory. */ }
      const result = openImageSheetPackets(packets, storage)
      if (await onRecovered(result, () => !current.signal.aborted) && !current.signal.aborted) onClose()
    } catch (reason) {
      if (!current.signal.aborted) setError((fileName ? fileName + '　' : '') + (reason instanceof Error ? reason.message : '画像を読み取れませんでした。'))
    } finally {
      worker?.terminate()
      task.current = null
      if (!current.signal.aborted) { setBusy(false); setStatus('') }
    }
  }

  return <div ref={dialog} role="dialog" aria-modal="true" aria-label="シート画像から復元" className="assetQuickPreviewBackdrop exportSettingsBackdrop"
    onDragOver={event => { event.preventDefault(); event.stopPropagation() }}
    onDrop={event => { event.preventDefault(); event.stopPropagation(); void recover(Array.from(event.dataTransfer.files)) }}>
    <section className="timingExportDialog">
      <header><strong>シート画像から復元</strong><button type="button" aria-label="閉じる" onClick={onClose}>×</button></header>
      <div className="timingExportDialogBody">
        <p>復元欄全体が写ったシートを撮影するか、画像をここにドロップしてください。複数ページはまとめて選べます。</p>
        <input hidden ref={input} type="file" accept="image/*" multiple aria-label="復元するシート画像" onChange={event => { void recover(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = '' }} />
        <input hidden ref={camera} type="file" accept="image/*" capture="environment" aria-label="シートを撮影" onChange={event => { void recover(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = '' }} />
        <div><button type="button" disabled={busy} onClick={() => input.current?.click()}>画像を選ぶ…</button>{' '}
          <button type="button" disabled={busy} onClick={() => camera.current?.click()}>カメラで撮影…</button></div>
        {status && <p role="status">{status}</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </section>
  </div>
}
