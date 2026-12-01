import { browserAssetBytes, browserAssetDataUrl, bytesToDataUrl, convertTgaToPng } from '@xsheet-remap/adapters'
import type { FileRef } from '@xsheet-remap/core'
import { loadImage } from './sheetImages'

export async function readClipImageSource(url: string, name: string, signal?: AbortSignal) {
  const embedded = await browserAssetBytes(url)
  if (embedded) return embedded
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`画像を読み込めません: ${name}`)
  return { bytes: new Uint8Array(await response.arrayBuffer()), mediaType: response.headers.get('content-type')?.split(';')[0] || 'application/octet-stream' }
}

/** Embed new pixels so tree materials survive moving the source files and saving XSR. */
export async function clipImageDataUrl(ref: FileRef): Promise<string> {
  if (!ref.objectUrl) throw new Error(`画像を読み込めません: ${ref.name}`)
  if (/\.tga$/i.test(ref.name)) {
    const { bytes } = await readClipImageSource(ref.objectUrl, ref.name)
    return bytesToDataUrl('image/png', await convertTgaToPng(bytes))
  }
  const embedded = await browserAssetDataUrl(ref.objectUrl)
  if (embedded) return embedded
  // Validate native assets, then embed their original bytes. Drawing through
  // an 8-bit canvas can round translucent off-white pixels to pure white.
  const image = await loadImage(ref.objectUrl)
  if (image.naturalWidth * image.naturalHeight > 100_000_000) throw new Error('画像が大きすぎます。')
  const { bytes, mediaType } = await readClipImageSource(ref.objectUrl, ref.name)
  return bytesToDataUrl(mediaType, bytes)
}
