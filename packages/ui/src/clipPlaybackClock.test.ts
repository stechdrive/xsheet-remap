import { expect, it, vi } from 'vitest'
import { playPreparedFrames } from './clipPlaybackClock'

function clock(fps: number, first: number, last: number, from = first) {
  let pending: FrameRequestCallback | undefined,
    looping = true
  const frames: number[] = [],
    finish = vi.fn()
  const stop = playPreparedFrames({
    fps,
    first,
    last,
    from,
    loop: () => looping,
    present: (n) => frames.push(n),
    finish,
    request: (cb) => {
      pending = cb
      return 1
    },
    cancel: () => {
      pending = undefined
    },
  })
  return {
    frames,
    finish,
    stop,
    noLoop() {
      looping = false
    },
    tick(now: number) {
      const cb = pending
      pending = undefined
      cb?.(now)
    },
  }
}
it.each([12, 23.976, 24, 30])(
  'presents every exposure at the declared %s fps over two loops on a 60 Hz display',
  (fps) => {
    const c = clock(fps, 11, 34)
    for (let i = 0; i / 60 < 48 / fps; i++) c.tick((i * 1000) / 60)
    expect(c.frames).toEqual(Array.from({ length: 48 }, (_, i) => 11 + (i % 24)))
    expect(c.finish).not.toHaveBeenCalled()
  },
)
it('stops at the last actually presented frame when the display misses a deadline', () => {
  const c = clock(24, 1, 20)
  for (const t of [1200, 1242, 1340, 1382]) c.tick(t)
  expect(c.frames).toEqual([1, 2])
  expect(c.finish).toHaveBeenCalledExactlyOnceWith(true)
})
it('finishes at the inclusive end even when looping is disabled after a wrap, and cancels a pending draw', () => {
  const c = clock(24, 5, 7, 6)
  for (const t of [0, 42, 84, 125]) c.tick(t)
  c.noLoop()
  for (const t of [167, 209, 250]) c.tick(t)
  expect(c.frames).toEqual([6, 7, 5, 6, 7])
  expect(c.finish).toHaveBeenCalledExactlyOnceWith(false)
  const cancelled = clock(24, 1, 2)
  cancelled.stop()
  cancelled.tick(0)
  expect(cancelled.frames).toEqual([])
})

it('reports a missed deadline at the end of a one-frame range', () => {
  const c = clock(24, 4, 4)
  c.noLoop()
  c.tick(0)
  c.tick(130)
  expect(c.frames).toEqual([4])
  expect(c.finish).toHaveBeenCalledExactlyOnceWith(true)
})
