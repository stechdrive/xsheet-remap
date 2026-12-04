import { expect, it } from 'vitest'
import { ClipPlaybackCache, playbackDivisor, playbackImageSize, type PreviewImage } from './clipPlaybackCache'

const image = (): PreviewImage => {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 32
  return { canvas, diagnostics: [] }
}
it('reserves space for the whole selection, preserves shared poses, and releases retired canvases', () => {
  const cache = new ClipPlaybackCache(8192, 2)
  const scene = { source: 'clip A', layout: 'layers' }
  cache.select(scene)
  const a = image(),
    b = image()
  cache.store('A', a)
  cache.store('B', b)
  expect(cache.reserve(new Set(['A', 'C']), 32, 32)).toBe(true)
  expect(b.canvas.width).toBe(0)
  const c = image()
  cache.store('C', c)
  cache.select({ ...scene })
  expect(cache.get('A')).toBe(a)
  expect(cache.reserve(new Set(['A', 'B', 'C']), 32, 32)).toBe(false)
  cache.select({ ...scene, layout: 'different material contents' })
  expect(a.canvas.width).toBe(0)
  expect(c.canvas.width).toBe(0)
  expect(cache.get('A')).toBeUndefined()
})
it('budgets by distinct poses and preserves the aspect ratio of odd-sized images', () => {
  expect(playbackDivisor(1920, 1080, 2)).toBe(1)
  expect(playbackDivisor(1920, 1080, 48)).toBe(2)
  expect(playbackImageSize(1921, 1081, 2)).toEqual({ width: 961, height: 541 })
  expect(() => playbackDivisor(1920, 1080, 2000)).toThrow('再生範囲')
})
