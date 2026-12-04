/** A timing check cannot skip a logical frame. Only advance the sheet after presenting that frame. */
export function playPreparedFrames(options: {
  fps: number
  first: number
  last: number
  from: number
  loop: () => boolean
  present: (frame: number) => void
  finish: (late: boolean) => void
  request: typeof requestAnimationFrame
  cancel: typeof cancelAnimationFrame
}) {
  const { fps, first, last, from } = options
  const duration = last - first + 1
  let start: number | undefined
  let displayed = -1
  let handle = 0,
    cancelled = false
  let current: number | undefined
  const tick = (now: number) => {
    start ??= now
    const elapsed = Math.floor(((now - start) * fps) / 1000)
    if (elapsed !== displayed) {
      if (elapsed !== displayed + 1) {
        options.finish(true)
        return
      }
      if (!options.loop() && current === last) {
        options.finish(false)
        return
      }
      current = first + ((from - first + elapsed) % duration)
      options.present(current)
      displayed = elapsed
    }
    if (!cancelled) handle = options.request(tick)
  }
  handle = options.request(tick)
  return () => {
    cancelled = true
    options.cancel(handle)
  }
}
