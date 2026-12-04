import { createTimelineFrameWorker } from './runtime'
import type { TimelineFrameRequest, TimelineFrameReply } from './timeline-frame-session'

type Open = Extract<TimelineFrameRequest, { type: 'open' }>
type Layers = Extract<TimelineFrameRequest, { type: 'render' }>['layers']

/** Serial access is shared by scrubbing and preparation, including the main-thread Canvas fallback. */
export async function openTimelineFrameReader(input: Omit<Open, 'type'>, signal: AbortSignal) {
  const worker = await createTimelineFrameWorker(signal)
  let queue: Promise<unknown> = Promise.resolve()
  let failed: Error | undefined
  let rejectPending: ((reason: unknown) => void) | undefined
  if ('onerror' in worker)
    worker.onerror = (event) => {
      failed = new Error(event.message || 'プレビューを開けませんでした。')
      rejectPending?.(failed)
    }
  signal.addEventListener('abort', () => rejectPending?.(signal.reason), { once: true })
  function request<T extends 'ready' | 'frame' | 'keys'>(
    message: TimelineFrameRequest,
    type: T,
    transfer: Transferable[] = [],
  ) {
    const result = queue.then(() => {
      signal.throwIfAborted()
      if (failed) throw failed
      return new Promise<Extract<TimelineFrameReply, { type: T }>>((resolve, reject) => {
        rejectPending = reject
        worker.onmessage = (event: MessageEvent<TimelineFrameReply>) => {
          const reply = event.data
          if (reply.type === type) resolve(reply as Extract<TimelineFrameReply, { type: T }>)
          else reject(new Error(reply.type === 'error' ? reply.message : 'プレビューの応答が不正です。'))
        }
        worker.postMessage(message, transfer)
      }).finally(() => {
        rejectPending = undefined
        worker.onmessage = null
      })
    })
    queue = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }
  const { width, height } = await request({ type: 'open', ...input }, 'ready', [
    input.bytes.buffer as ArrayBuffer,
  ])
  return {
    width,
    height,
    keys: (frame: number, count: number, layers: Layers) =>
      request({ type: 'keys', frame, count, layers }, 'keys').then((r) => r.keys),
    render: (frame: number, layers: Layers) => request({ type: 'render', frame, layers }, 'frame'),
  }
}
