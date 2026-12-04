import type { CutGroupProjectDocument, SheetTimingRole } from '@xsheet-remap/core'
import type { AudioPlayheadStore } from './audioPlayheadStore'
import {
  ClipPlaybackCache,
  playbackDivisor,
  playbackImageSize,
  previewImage,
  type PreviewImage,
} from './clipPlaybackCache'
import { playPreparedFrames } from './clipPlaybackClock'
import { openClipPlayback } from './clipPlaybackSource'

export type PlaybackPhase = 'stopped' | 'preparing' | 'playing'
export function connectClipPlayback(options: {
  document: CutGroupProjectDocument
  role: SheetTimingRole
  surface: HTMLCanvasElement
  cache: ClipPlaybackCache
  origin: number
  count: number
  fps: number
  store: AudioPlayheadStore
  loop: () => boolean
  status: (phase: PlaybackPhase, message: string) => void
  diagnostics: (message: string) => void
}) {
  const { document: project, role, surface, cache, origin, count, fps, store } = options
  const cutId = project.activeCutId
  const lifetime = new AbortController()
  const source = openClipPlayback(project, role, cache, lifetime.signal)
  const names = new Map(project.clipDocument!.nodes.map((n) => [n.id, n.name]))
  const describe = (message: string) => message.replace(/[a-f0-9]{32}/g, (id) => names.get(id) ?? id)
  let revision = 0,
    active = false,
    publishing = false
  let cancelClock: (() => void) | undefined
  let owner = surface.ownerDocument
  let frameWindow: Window = owner.defaultView ?? window
  let previous: PreviewImage | undefined
  function reset() {
    cancelClock?.()
    cancelClock = undefined
    active = false
    return ++revision
  }
  function guard(ticket: number) {
    if (ticket !== revision || lifetime.signal.aborted)
      throw new DOMException('キャンセルしました。', 'AbortError')
  }
  function cursor() {
    const head = store.getSnapshot()
    return head.cutId === cutId ? head.frame : origin
  }
  function paint(
    frame: number,
    image: PreviewImage,
    warnings: string[],
    mode: 'still' | 'playback' = 'still',
  ) {
    if (previous !== image) {
      const bitmap = image.canvas
      if (surface.width !== bitmap.width) surface.width = bitmap.width
      if (surface.height !== bitmap.height) surface.height = bitmap.height
      const ctx = surface.getContext('2d')
      if (!ctx) throw new Error('プレビューの描画領域を確保できません。')
      ctx.globalCompositeOperation = 'copy'
      ctx.drawImage(bitmap, 0, 0)
      previous = image
    }
    if (mode === 'still') options.diagnostics(describe([...warnings, ...image.diagnostics].join('、')))
    surface.dataset.presentation = mode
    surface.dataset.renderedFrame = String(frame)
    surface.hidden = false
  }
  function hide() {
    surface.hidden = true
    delete surface.dataset.presentation
    delete surface.dataset.renderedFrame
    previous = undefined
  }
  function fail(ticket: number, error: unknown) {
    if (ticket !== revision || lifetime.signal.aborted) return
    reset()
    hide()
    options.diagnostics('')
    options.status('stopped', describe(error instanceof Error ? error.message : String(error)))
  }
  async function still(message = '') {
    const ticket = reset(),
      frame = cursor() - origin
    options.status('stopped', message)
    if (surface.dataset.renderedFrame !== String(frame)) hide()
    try {
      const reader = await source
      guard(ticket)
      const [key] = await reader.keys(frame, 1, false, () => guard(ticket))
      guard(ticket)
      const id = '1/' + key
      let image = cache.get(id)
      if (!image) {
        hide()
        const pixels = await reader.render(frame, false)
        guard(ticket)
        const fits = cache.reserve(new Set([id]), pixels.width, pixels.height)
        image = previewImage(pixels, 1)
        if (fits) cache.store(id, image)
        else {
          try {
            paint(frame, image, reader.warnings)
          } finally {
            image.canvas.width = image.canvas.height = 0
            previous = undefined
          }
          return
        }
      }
      paint(frame, image, reader.warnings)
    } catch (error) {
      fail(ticket, error)
    }
  }
  async function play(first: number, last: number) {
    const ticket = reset()
    active = true
    options.status('preparing', '再生するコマを確認中…')
    try {
      if (
        !Number.isSafeInteger(first) ||
        !Number.isSafeInteger(last) ||
        first < origin ||
        last >= origin + count ||
        first > last
      )
        throw new Error('再生範囲の開始・終了コマを確認してください。')
      const reader = await source
      guard(ticket)
      const keys = await reader.keys(first - origin, last - first + 1, true, () => guard(ticket))
      guard(ticket)
      const representatives = new Map<string, number>()
      keys.forEach((key, i) => {
        if (!representatives.has(key)) representatives.set(key, first - origin + i)
      })
      const divisor = playbackDivisor(reader.width, reader.height, representatives.size)
      const size = playbackImageSize(reader.width, reader.height, divisor)
      const id = (key: string) => divisor + '/' + key
      const selected = new Set(Array.from(representatives.keys(), id))
      if (!cache.reserve(selected, size.width, size.height)) throw new Error('再生範囲を短くしてください。')
      let prepared = 0
      for (const [key, frame] of representatives) {
        if (!cache.get(id(key))) {
          options.status('preparing', `再生画像を準備中 ${prepared} / ${selected.size} 枚`)
          const pixels = await reader.render(frame, true)
          guard(ticket)
          cache.store(id(key), previewImage(pixels, divisor))
        }
        prepared++
      }
      const sequence = keys.map((key) => cache.get(id(key))!)
      const head = cursor()
      const from = head >= first && head < last ? head : first
      const resolution = divisor === 1 ? '' : `（再生画像 1/${divisor}）`
      // Changing a diagnostic's wrapped height while the clock runs can resize and repaint
      // the paper. Publish the range's diagnostics before starting; stills show their own.
      const diagnostics = new Set(reader.warnings)
      for (const key of selected) for (const message of cache.get(key)!.diagnostics) diagnostics.add(message)
      options.diagnostics(describe([...diagnostics].join('、')))
      options.status('playing', `${fps} fps${resolution}`)
      const view = frameWindow
      const settle = view.requestAnimationFrame(() => {
        cancelClock = playPreparedFrames({
          first,
          last,
          from,
          fps,
          loop: options.loop,
          request: (callback) => view.requestAnimationFrame(callback),
          cancel: (handle) => view.cancelAnimationFrame(handle),
          present(frame) {
            try {
              paint(frame - origin, sequence[frame - first], reader.warnings, 'playback')
            } catch (error) {
              fail(ticket, error)
              return
            }
            publishing = true
            try {
              store.publish({ cutId, frame })
            } finally {
              publishing = false
            }
          },
          finish(late) {
            void still(
              late
                ? `${fps} fpsに追いつけなかったため、${cursor()}コマで停止しました。`
                : `${fps} fpsで再生完了`,
            )
          },
        })
      })
      cancelClock = () => view.cancelAnimationFrame(settle)
    } catch (error) {
      fail(ticket, error)
    }
  }
  const release = store.subscribe(() => {
    if (!publishing) void still()
  })
  const visibility = () => {
    if (active && owner.hidden) void still('画面が非表示になったため停止しました。')
  }
  owner.addEventListener('visibilitychange', visibility)
  hide()
  options.diagnostics('')
  void still()
  return {
    toggle(first: number, last: number) {
      if (active) void still()
      else void play(first, last)
    },
    stop() {
      if (active) void still()
    },
    setDisplayWindow(view: Window) {
      if (view === frameWindow) return
      owner.removeEventListener('visibilitychange', visibility)
      frameWindow = view
      owner = view.document
      owner.addEventListener('visibilitychange', visibility)
      previous = undefined
      void still()
    },
    dispose() {
      reset()
      release()
      owner.removeEventListener('visibilitychange', visibility)
      lifetime.abort()
      hide()
    },
  }
}
