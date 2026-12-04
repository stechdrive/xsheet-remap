import type { ClipCanvasSettings, ClipImportData } from '@xsheet-remap/core'
import type { ClipWriteOptions, ClipWriteResult } from './writer'
import type { Pixels } from './raster'
function request<T>(message: object, progress?: (message: string) => void, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./clip-document.worker.ts', import.meta.url), { type: 'module' })
    const dispose = () => { worker.terminate(); signal?.removeEventListener('abort', abort) }
    const abort = () => { dispose(); reject(new DOMException('キャンセルしました。', 'AbortError')) }
    if (signal?.aborted) { abort(); return }
    signal?.addEventListener('abort', abort, { once: true })
    worker.onmessage = event => {
      const data = event.data
      if (data.type === 'progress') progress?.(data.message)
      else { dispose(); if (data.type === 'error') reject(new Error(data.message)); else resolve(data.result as T) }
    }
    worker.onerror = event => { dispose(); reject(new Error(event.message || 'CLIP作成処理を開始できませんでした。')) }
    worker.postMessage(message)
  })
}
export async function createTimelineFrameWorker(signal: AbortSignal) {
  const worker = new Worker(new URL('./clip-preview.worker.ts', import.meta.url), { type: 'module' })
  let close = () => worker.terminate()
  const dispose = () => { close(); signal.removeEventListener('abort', dispose) }
  signal.addEventListener('abort', dispose, { once: true })
  try {
    const supported = await new Promise<boolean>((resolve, reject) => {
      const abort = () => reject(new DOMException('キャンセルしました。','AbortError'))
      if (signal.aborted) { abort(); return }
      signal.addEventListener('abort', abort, {once:true})
      worker.onmessage = event => { signal.removeEventListener('abort',abort); resolve(event.data.supported) }
      worker.onerror = event => { signal.removeEventListener('abort',abort); reject(new Error(event.message)) }
      worker.postMessage({type:'probe'})
    })
    if (supported) return worker
    worker.terminate()
    const { timelineFrameSession } = await import('./timeline-frame-session')
    signal.throwIfAborted()
    const channel = new MessageChannel()
    const session = timelineFrameSession((width,height) => {
      const surface = document.createElement('canvas')
      surface.width=width; surface.height=height
      return surface
    }, (value,transfer=[])=>channel.port2.postMessage(value,transfer))
    close = () => { session.dispose(); channel.port1.close(); channel.port2.close() }
    channel.port2.onmessage = event => { void session.handle(event.data) }
    return channel.port1
  } catch (error) { dispose(); throw error }
}
export function inspectClipFile(bytes: Uint8Array, signal?: AbortSignal): Promise<ClipCanvasSettings> { return request({ type: 'inspect', bytes }, undefined, signal) }
export function convertTgaToPng(bytes: Uint8Array): Promise<Uint8Array> { return request({ type: 'tga', bytes, output: 'png' }) }
export function readTgaPixels(bytes: Uint8Array, maxPixels: number, signal: AbortSignal): Promise<Pixels> { return request({ type: 'tga', bytes, output: 'pixels', maxPixels }, undefined, signal) }
export function readClipFile(bytes: Uint8Array, fileName: string, signal?: AbortSignal): Promise<ClipImportData> { return request({ type: 'read', bytes, fileName }, undefined, signal) }
export async function previewClipLayer(source: Uint8Array | string, layerId: number, signal?: AbortSignal): Promise<import('./preview').ClipLayerPreview> {
  const reader = createClipPreviewSession(source, signal)
  try { return await reader.read(layerId) } finally { reader.dispose() }
}

/** One source/database per Quick Look request, including its fallback gallery. */
export function createClipPreviewSession(source: Uint8Array | string, signal?: AbortSignal) {
  type Preview = import('./preview').ClipLayerPreview
  let worker: Worker | undefined, nextId = 0, disposed = false
  const pending = new Map<number, { resolve: (value: Preview) => void; reject: (error: Error) => void }>()
  const dispose = (error: Error = new DOMException('キャンセルしました。', 'AbortError')) => {
    disposed = true
    worker?.terminate(); worker = undefined
    signal?.removeEventListener('abort', abort)
    for (const request of pending.values()) request.reject(error)
    pending.clear()
  }
  const abort = () => dispose()
  signal?.addEventListener('abort', abort, { once: true })
  return {
    dispose,
    get closed() { return disposed },
    read(layerId: number): Promise<Preview> {
      if (disposed || signal?.aborted) { dispose(); return Promise.reject(new DOMException('キャンセルしました。', 'AbortError')) }
      return new Promise((resolve, reject) => {
        const id = nextId++
        const first = !worker
        try {
          if (!worker) {
            worker = new Worker(new URL('./clip-preview.worker.ts', import.meta.url), { type: 'module' })
            worker.onmessage = event => {
              const data = event.data, request = pending.get(data.id)
              if (!request) return
              pending.delete(data.id)
              if (data.type === 'error') request.reject(new Error(data.message))
              else request.resolve(data.result as Preview)
            }
            worker.onerror = event => dispose(new Error(event.message || 'CLIPプレビューを開始できませんでした。'))
          }
          pending.set(id, { resolve, reject })
          // Borrowed source bytes must remain usable for save/export and Undo.
          worker.postMessage(first ? { id, source, layerId } : { id, layerId })
        } catch (error) { reject(error); dispose(error instanceof Error ? error : new Error(String(error))) }
      })
    },
  }
}
export function readClipAudioFile(bytes: Uint8Array, layerId: number, timelineId: string, signal?: AbortSignal): Promise<import('./audio').ClipAudioReadResult> { return request({ type: 'audio', bytes, layerId, timelineId }, undefined, signal) }
export function generateClipFile({ transparentWhite, ...options }: ClipWriteOptions & { transparentWhite?: boolean }, progress?: (message: string) => void, signal?: AbortSignal): Promise<ClipWriteResult> {
  return request({ type: 'write', options, transparentWhite }, progress, signal)
}
