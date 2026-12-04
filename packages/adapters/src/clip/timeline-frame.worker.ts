import { timelineFrameSession } from './timeline-frame-session'

const session = timelineFrameSession(
  (width, height) => new OffscreenCanvas(width, height),
  (value, transfer = []) => self.postMessage(value, { transfer }),
)
export function handleTimelineFrame(event: MessageEvent) {
  return session.handle(event.data)
}
