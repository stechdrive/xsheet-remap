import { hasStandardTimingRowLines, type SheetTemplateGrid } from '@xsheet-remap/core'

const lineClass = {
  thin: 'gridLine',
  regular: 'gridLine gridLineRegular',
  medium: 'gridLine gridLineMedium',
  strong: 'gridLine gridLineStrong gridLineMajor',
}
const weightOrder = { thin: 0, regular: 1, medium: 2, strong: 3 }

/** Round each absolute time boundary once, including those before the cut. */
export function intervalIndexAtBoundary(elapsedFrames: number, framesPerInterval: number): number | undefined {
  const index = Math.round(elapsedFrames / framesPerInterval)
  return Math.round(index * framesPerInterval) === elapsedFrames ? index : undefined
}

export function elapsedSecondsAtFrame(elapsedFrames: number, fps: number): number {
  const second = Math.floor(elapsedFrames / fps)
  return elapsedFrames >= Math.round((second + 1) * fps) ? second + 1 : second
}

export function gridRowLineAt(
  grid: Pick<SheetTemplateGrid, 'majorLineEvery' | 'rowLineRules'>,
  elapsedAtTop: number,
  fps: number,
  keepPrintedRows = false,
): (row: number) => string {
  if (!keepPrintedRows && hasStandardTimingRowLines(grid.rowLineRules)) {
    return row => {
      const elapsed = elapsedAtTop + row
      if (intervalIndexAtBoundary(elapsed, fps) !== undefined) return lineClass.strong
      if (intervalIndexAtBoundary(elapsed, fps / 2) !== undefined) return lineClass.medium
      if (intervalIndexAtBoundary(elapsed, fps / 4) !== undefined) return lineClass.regular
      return lineClass.thin
    }
  }
  const first = keepPrintedRows ? 0 : elapsedAtTop
  const rules = grid.rowLineRules
  if (!rules?.length) {
    return row => (first + row) % (grid.majorLineEvery ?? 999) === 0 ? lineClass.strong : lineClass.thin
  }
  const strongestFirst = [...rules].sort((a, b) => weightOrder[b.weight] - weightOrder[a.weight])
  return row => {
    const rule = strongestFirst.find(rule => (first + row - (rule.offset ?? 0)) % rule.every === 0)
    return lineClass[rule?.weight ?? 'thin']
  }
}
