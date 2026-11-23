const BROWSER_URL = 'https://stechdrive.github.io/xsheet-remap/'
export const SHEET_LINK_PREFIX = BROWSER_URL + '#s='
export const SHEET_IMAGE_URL = BROWSER_URL + '#scan=1'
export const TILE_SIDE = 96
export const TILE_BYTES = 694
export const TILE_STEP = 100
export const SHEET_IMAGE_SIDE = 3 * TILE_STEP
export const CENTER_BLACK_SIDE = 82 // Version 6, 41 modules at two pixels each.
export const CENTER_START = (SHEET_IMAGE_SIDE - CENTER_BLACK_SIDE) / 2
export const TILE_SLOTS = [0, 1, 2, 3, 5, 6, 7, 8] as const

// Each ECC200 tile carries 694 bytes. A two-byte envelope prefixes the existing checked packet.
export const IMAGE_LENGTH_BYTES = Uint16Array.BYTES_PER_ELEMENT
export const MAX_IMAGE_PACKET_BYTES = TILE_SLOTS.length * TILE_BYTES - IMAGE_LENGTH_BYTES
export const MAX_SCAN_PIXELS = 32_000_000
