import type { CutGroupProjectDocument } from '@xsheet-remap/core'
import type { ClipImagePixels, TimelinePixels } from '@xsheet-remap/adapters'

export const MAX_PREVIEW_FRAMES = 24_000
const cacheBytes = 160 * 1024 * 1024
const cacheEntries = 1024
const rangeMessage = '再生範囲を短くしてください。'

export function playbackImageSize(width: number, height: number, divisor: number) {
  return { width: Math.ceil(width / divisor), height: Math.ceil(height / divisor) }
}
function imageCost(width: number, height: number) {
  return Math.max(4096, width * height * 4)
}
export function playbackDivisor(width: number, height: number, poses: number, budget = cacheBytes) {
  if (poses <= cacheEntries) {
    for (const divisor of [1, 2, 4, 8]) {
      const size = playbackImageSize(width, height, divisor)
      if (imageCost(size.width, size.height) * poses <= budget) return divisor
    }
  }
  throw new Error('再生画像がキャッシュ容量を超えます。' + rangeMessage)
}

/** The source is immutable. The layer tree includes everything the writer can change visually.
 * Look up actual decoded pixels for added materials, including externally reconnected files. */
export async function previewScene(
  document: CutGroupProjectDocument,
  images: Record<string, ClipImagePixels>,
  signal: AbortSignal,
) {
  const clip = document.clipDocument!
  const materials: unknown[] = []
  for (const [id, image] of Object.entries(images)) {
    signal.throwIfAborted()
    const bytes = image.data
    const buffer =
      bytes.buffer instanceof ArrayBuffer
        ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
        : new Uint8Array(bytes)
    // Native file inputs can change in place. Without Web Crypto, reuse only within this revision.
    const hash = globalThis.crypto?.subtle && (await crypto.subtle.digest('SHA-256', buffer))
    materials.push([id, image.width, image.height, hash ? Array.from(new Uint8Array(hash)) : null])
  }
  const layers = clip.nodes.map((n) => [
    n.id,
    n.sourceLayerId,
    n.parentId,
    n.kind,
    n.name,
    n.visible,
    n.opacity,
    n.blendMode,
    n.writeAnimationEnabled,
  ])
  return {
    source: clip.source?.dataUrl,
    layout: JSON.stringify([document.projectId, clip.canvas, layers, materials]),
    revision: globalThis.crypto?.subtle ? undefined : Symbol(),
  }
}
type Scene = { source?: string; layout: string; revision?: symbol }
export interface PreviewImage {
  canvas: HTMLCanvasElement
  diagnostics: string[]
}
export function previewImage(pixels: TimelinePixels, divisor: number): PreviewImage {
  const full = document.createElement('canvas')
  full.width = pixels.width
  full.height = pixels.height
  const context = full.getContext('2d')
  if (!context) throw new Error('プレビューの描画領域を確保できません。')
  context.putImageData(new ImageData(pixels.rgba, pixels.width, pixels.height), 0, 0)
  if (divisor === 1) return { canvas: full, diagnostics: pixels.diagnostics }
  const size = playbackImageSize(full.width, full.height, divisor)
  const reduced = document.createElement('canvas')
  reduced.width = size.width
  reduced.height = size.height
  try {
    const target = reduced.getContext('2d')
    if (!target) throw new Error('プレビューの描画領域を確保できません。')
    target.drawImage(full, 0, 0, reduced.width, reduced.height)
    return { canvas: reduced, diagnostics: pixels.diagnostics }
  } finally {
    full.width = full.height = 0
  }
}

/** Stores display surfaces only. Lookup keys include playback resolution as well as the evaluated pose. */
export class ClipPlaybackCache {
  private scene?: Scene
  private images = new Map<string, PreviewImage>()
  private bytes = 0
  constructor(
    private budget = cacheBytes,
    private limit = cacheEntries,
  ) {}
  select(scene: Scene) {
    if (
      this.scene?.source !== scene.source ||
      this.scene?.layout !== scene.layout ||
      this.scene?.revision !== scene.revision
    )
      this.clear()
    this.scene = scene
  }
  get(key: string) {
    return this.images.get(key)
  }
  /** Evict only images outside the selection. All selected images must fit together before playback. */
  reserve(keys: ReadonlySet<string>, width: number, height: number) {
    const missing = Array.from(keys).filter((key) => !this.images.has(key)).length
    const extra = missing * imageCost(width, height)
    if (extra > this.budget || keys.size > this.limit) return false
    for (const [key] of this.images) {
      if (this.bytes + extra <= this.budget && this.images.size + missing <= this.limit) break
      if (!keys.has(key)) this.release(key)
    }
    return this.bytes + extra <= this.budget && this.images.size + missing <= this.limit
  }
  store(key: string, image: PreviewImage) {
    this.release(key)
    this.bytes += imageCost(image.canvas.width, image.canvas.height)
    this.images.set(key, image)
  }
  private release(key: string) {
    const image = this.images.get(key)
    if (!image) return
    this.bytes -= imageCost(image.canvas.width, image.canvas.height)
    image.canvas.width = image.canvas.height = 0
    this.images.delete(key)
  }
  clear() {
    for (const key of this.images.keys()) this.release(key)
    this.scene = undefined
  }
}
