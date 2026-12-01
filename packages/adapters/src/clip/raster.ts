// CLIP format implementation is shared through celcodec; app policy stays here.
import * as native from "celcodec/write"
import { codecFunction } from "./material/celcodec"
export const encodeRaster = codecFunction(native.encodeRaster)
export const placePixels = codecFunction(native.placePixels)
export const reducePixels = codecFunction(native.reducePixels)
export const png = codecFunction(native.png)
export type { Pixels } from "celcodec/write"

export type ClipImagePixels = native.Pixels & { canvasDecodedSource?: string }

/** Apply the export key to a worker-owned copy of an imported image. */
export function keyWhitePixels({ data, canvasDecodedSource }: ClipImagePixels): void {
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] !== 255 || data[i + 1] !== 255 || data[i + 2] !== 255) continue
    // A browser-only 2D decode can round translucent off-white up to white.
    if (canvasDecodedSource && data[i + 3] > 0 && data[i + 3] < 255)
      throw new Error(`「${canvasDecodedSource}」の半透明部分の白を正確に判定できません。元画像をPNGに変換して登録してください。`)
    data[i + 3] = 0
  }
}
