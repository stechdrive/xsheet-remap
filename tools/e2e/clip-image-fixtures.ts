/** Small, asymmetric source images with independently specified straight RGBA pixels. */
export interface ClipImageFixture {
  name: string
  fileName: string
  width: number
  height: number
  bytes: Buffer
  colors: number[][]
  whitePixels: number[]
}

const header = Buffer.alloc(18)
header[2] = 10
header.writeUInt16LE(3, 12)
header.writeUInt16LE(2, 14)
header[16] = 32
header[17] = 8

export const scanTga: ClipImageFixture = {
  name: 'scan', fileName: 'scan.TGA', width: 3, height: 2,
  // Bottom-up BGRA. The bottom row starts with a two-pixel RLE packet.
  bytes: Buffer.concat([header, Buffer.from([
    0x81, 56, 34, 12, 128, 0, 254, 255, 255, 255,
    2, 255, 255, 255, 255, 254, 255, 255, 63, 255, 255, 255, 99,
  ])]),
  colors: [
    [255, 255, 255, 255], [255, 255, 254, 63], [255, 255, 255, 99],
    [12, 34, 56, 128], [12, 34, 56, 128], [255, 255, 254, 255],
  ],
  whitePixels: [0, 2],
}

export const referencePng: ClipImageFixture = {
  name: 'reference', fileName: 'reference.png', width: 2, height: 4,
  // Encoded from the RGBA values below by FFmpeg, independently of the app's PNG encoder.
  bytes: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAAECAYAAACk7+45AAAACXBIWXMAAAAAAAAAAQCEeRdzAAAALUlEQVR4nGP8ICD4n+/9OwUW/vfvGBj+Myxi4XBpqfuxp+YWy4891U1i4hIMABw9DwSf/DmWAAAAAElFTkSuQmCC', 'base64'),
  colors: [
    [240, 16, 17, 255], [254, 255, 255, 31],
    [255, 255, 255, 255], [255, 254, 255, 193],
    [7, 67, 131, 125], [255, 255, 255, 87],
    [255, 255, 254, 255], [21, 22, 23, 255],
  ],
  whitePixels: [2, 5],
}
