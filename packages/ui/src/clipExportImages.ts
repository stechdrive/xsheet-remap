import { assetAbsolutePath, type CutGroupProjectDocument, type ClipRegistrationPlan } from '@xsheet-remap/core'
import { isTauriHost, nativeFileSource, readTgaPixels, retainBrowserFiles, type ClipImagePixels } from '@xsheet-remap/adapters'
import { readClipImageSource } from './clipImageImport'
import { loadImage } from './sheetImages'

function checkDimensions(width: number, height: number, maxPixels: number) {
  if (!width || !height || width * height > maxPixels) throw new Error('登録画像の展開サイズが大きすぎます。登録する素材を分けてください。')
}

async function readClipPixels(url: string, name: string, maxPixels: number, signal: AbortSignal): Promise<ClipImagePixels> {
  const { bytes, mediaType } = await readClipImageSource(url, name, signal)
  signal.throwIfAborted()
  // Earlier XSRs can contain raw TGA bytes. New tree images are lossless PNGs.
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
  if (!png && (/\.tga$/i.test(name) || /^image\/(?:x-)?(?:tga|targa)$/i.test(mediaType))) return readTgaPixels(bytes, maxPixels, signal)

  // Keep RGB independent of alpha: a Canvas2D round trip can turn 254 into 255.
  const runtime = await import('./canvasKitRuntime').then(module => module.loadCanvasKit()).catch(() => null)
  signal.throwIfAborted()
  const kit = runtime?.kit, decoded = kit?.MakeImageFromEncoded(bytes)
  if (kit && decoded) {
    try {
      const width = decoded.width(), height = decoded.height()
      checkDimensions(width, height, maxPixels)
      const data = decoded.readPixels(0, 0, { width, height, colorType: kit.ColorType.RGBA_8888, alphaType: kit.AlphaType.Unpremul, colorSpace: kit.ColorSpace.SRGB })
      if (data instanceof Uint8Array) return { width, height, channels: 4, data }
    } finally { decoded.delete() }
  }
  // Keep support for formats decoded only by the host browser.
  let image: HTMLImageElement
  try { image = await loadImage(url) } catch { throw new Error(`画像を読み込めません: ${name}。画像形式と素材の接続を確認してください。`) }
  signal.throwIfAborted()
  const width = image.naturalWidth, height = image.naturalHeight
  checkDimensions(width, height, maxPixels)
  const canvas = document.createElement('canvas')
  canvas.width = width; canvas.height = height
  try {
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('画像を読み込めませんでした。')
    context.drawImage(image, 0, 0)
    return { width, height, channels: 4, data: new Uint8Array(context.getImageData(0, 0, width, height).data.buffer), canvasDecodedSource: name }
  } finally { canvas.width = canvas.height = 0 }
}

export async function loadClipImages(document: CutGroupProjectDocument, plan: ClipRegistrationPlan, signal: AbortSignal): Promise<Record<string, ClipImagePixels>> {
  const release = retainBrowserFiles([document, plan])
  try { return await loadRetainedClipImages(document, plan, signal) } finally { release() }
}

async function loadRetainedClipImages(document: CutGroupProjectDocument, plan: ClipRegistrationPlan, signal: AbortSignal): Promise<Record<string, ClipImagePixels>> {
  const result: Record<string, ClipImagePixels> = {}
  const requests = plan.document ? plan.document.nodes.filter(node => node.sourceLayerId === undefined && node.kind === 'raster' && (node.assetId || node.imageDataUrl)).map(node => ({ id: node.id, assetId: node.assetId, imageDataUrl: node.imageDataUrl }))
    : [...new Set(plan.folders.flatMap(folder => folder.cels.flatMap(cel => cel.assetId ? [cel.assetId] : [])))].map(id => ({ id, assetId: id, imageDataUrl: undefined }))
  let totalBytes = 0
  for (const { id, assetId, imageDataUrl } of requests) {
    signal.throwIfAborted()
    const asset = document.assets.find(asset => asset.assetId === assetId)
    if (!asset && !imageDataUrl) throw new Error(`割り当て済みの画像が見つかりません: ${id}`)
    const path = asset && assetAbsolutePath(asset, document.assetRoot)
    const url = imageDataUrl ?? (isTauriHost() && path ? await nativeFileSource(path) : asset?.thumbnailUrl)
    if (!url) throw new Error(`画像を読み込めません。素材を再接続してください: ${asset?.displayName ?? id}`)
    const maxPixels = Math.min(100_000_000, (512 * 1024 * 1024 - totalBytes) / 4)
    const image = await readClipPixels(url, asset?.originalFileName ?? id, maxPixels, signal)
    totalBytes += image.data.byteLength
    result[id] = image
  }
  return result
}
