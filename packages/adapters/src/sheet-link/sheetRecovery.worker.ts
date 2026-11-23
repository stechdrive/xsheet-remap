import { readSheetImage } from './read-image'

self.onmessage = (event: MessageEvent<ImageData>) => {
  try {
    const packet = readSheetImage(event.data)
    self.postMessage({ packet }, { transfer: [packet.buffer] })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : '復元欄を読み取れませんでした。' })
  }
}
