import initSqlJs from 'sql.js'
// Loaded on demand for CLIP I/O; its stable entry name identifies the Pages runtime cache.
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url'
import seedUrl from './blank.clip?url'
import { inspectClip, writeClip, type ClipWriteOptions } from './writer'
import { readClip } from './reader'
import { readClipAudio } from './audio'
import { keyWhitePixels, png } from './raster'
import { decodeTga } from './tga'
type TgaRequest = { type: 'tga'; bytes: Uint8Array; output: 'png' | 'pixels'; maxPixels?: number }
const scope = globalThis as unknown as {
  onmessage: (event: MessageEvent<TgaRequest | { type: 'inspect'; bytes: Uint8Array } | { type: 'read'; bytes: Uint8Array; fileName: string } | { type: 'audio'; bytes: Uint8Array; layerId: number; timelineId: string } | { type: 'write'; options: ClipWriteOptions; transparentWhite?: boolean }>) => void
  postMessage: (value: unknown, transfer?: Transferable[]) => void
}
scope.onmessage = async event => {
  try {
    if (event.data.type === 'tga') {
      const pixels = decodeTga(event.data.bytes, event.data.maxPixels)
      const result = event.data.output === 'png' ? png(pixels) : pixels
      const data = result instanceof Uint8Array ? result : result.data
      scope.postMessage({ type: 'done', result }, [data.buffer as ArrayBuffer])
      return
    }
    const SQL = await initSqlJs({ locateFile: () => wasmUrl })
    if (event.data.type === 'inspect') scope.postMessage({ type: 'done', result: inspectClip(SQL, event.data.bytes) })
    else if (event.data.type === 'read') scope.postMessage({ type: 'done', result: await readClip(SQL, event.data.bytes, event.data.fileName) })
    else if (event.data.type === 'audio') scope.postMessage({ type: 'done', result: readClipAudio(SQL, event.data.bytes, event.data.layerId, event.data.timelineId) })
    else {
      const response = await fetch(seedUrl)
      if (!response.ok) throw new Error('新規CLIPの雛形を読み込めませんでした。')
      if (event.data.transparentWhite) {
        for (const image of Object.values(event.data.options.images)) keyWhitePixels(image)
      }
      const result = await writeClip(SQL, new Uint8Array(await response.arrayBuffer()), event.data.options, message => scope.postMessage({ type: 'progress', message }))
      scope.postMessage({ type: 'done', result }, [result.bytes.buffer as ArrayBuffer])
    }
  } catch (error) { scope.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) }) }
}
