import { logicalSheetDisplayFrameEnd, logicalSheetDisplayFrameStart, logicalSheetOfficialFrameEnd, type CutProject, type SheetHit, type SheetTemplate } from '@xsheet-remap/core'
import { paperTrackOrderForRole } from './app-sheet-geometry'
import type { SheetRangeSelection, SheetSelection, TimingEditSession } from './appTypes'
import { projectTimingHitForFrame } from './sheet-layers-hit-geometry'
import { clampNumber, rangeSelectionFromHits, sheetRoleForHit } from './sheetInteraction'

export function nextProjectTimingHit(template: SheetTemplate, project: CutProject, current: SheetHit | null, trackDelta: number, frameDelta: number): SheetHit | null {
  const role = current ? sheetRoleForHit(current) : 'cell'
  const tracks = paperTrackOrderForRole(project, role, template)
  const trackIndex = current?.paperTrack ? Math.max(0, tracks.indexOf(current.paperTrack)) : 0
  const track = tracks[clampNumber(trackIndex + (current ? trackDelta : 0), 0, tracks.length - 1)]
  if (!track) return null
  const start = logicalSheetDisplayFrameStart(project.logicalSheet)
  const frame = clampNumber(current ? current.frame + frameDelta : start, start, logicalSheetDisplayFrameEnd(project.logicalSheet))
  return projectTimingHitForFrame(template, project, role, track, frame) ?? current
}

export function timingRangeStep(range: SheetRangeSelection): number {
  const width = range.frameEnd - range.frameStart + 1
  return range.timingStep ?? (range.focusFrame < range.anchorFrame ? -width : width)
}

/** Keep the entry anchor and stride independent of the editable part of the range. */
export function timingInputRangeAt(template: SheetTemplate, project: CutProject, range: SheetRangeSelection, anchorFrame: number): SheetRangeSelection | null {
  const { role, anchorHit, focusHit } = range
  if ((role !== 'action' && role !== 'cell') || !anchorHit.paperTrack || !focusHit.paperTrack) return null
  const start = logicalSheetDisplayFrameStart(project.logicalSheet)
  const end = logicalSheetDisplayFrameEnd(project.logicalSheet)
  if (anchorFrame < start || anchorFrame > end) return null
  const step = timingRangeStep(range)
  const focusFrame = clampNumber(anchorFrame + step - Math.sign(step), start, end)
  const anchor = projectTimingHitForFrame(template, project, role, anchorHit.paperTrack, anchorFrame)
  const focus = projectTimingHitForFrame(template, project, role, focusHit.paperTrack, focusFrame)
  if (!anchor || !focus) return null
  const next = rangeSelectionFromHits(template, anchor, focus, range.paperTracks)
  return next && { ...next, timingStep: step }
}

export function timingBoundaryLabel(project: CutProject, step: number): string {
  const sheet = project.logicalSheet
  if (step < 0) return logicalSheetDisplayFrameStart(sheet) === sheet.frameOrigin ? 'カット頭' : 'ダミー先頭'
  return logicalSheetDisplayFrameEnd(sheet) === logicalSheetOfficialFrameEnd(sheet) ? 'カット尻' : 'ダミー末尾'
}

export function timingSelectionAfterEntry(
  template: SheetTemplate, project: CutProject, target: TimingEditSession['target'], advance: boolean,
): Extract<SheetSelection, { kind: 'cell' | 'range' }> {
  if (!advance) return target
  const end = logicalSheetDisplayFrameEnd(project.logicalSheet)
  if (target.kind === 'cell') {
    if (target.hit.frame === end) return { ...target, entryStopped: true }
    return { kind: 'cell', hit: nextProjectTimingHit(template, project, target.hit, 0, 1) ?? target.hit }
  }
  const step = timingRangeStep(target.range)
  const anchor = target.range.anchorFrame + step
  if (anchor < logicalSheetDisplayFrameStart(project.logicalSheet) || anchor > end) {
    return { kind: 'range', range: { ...target.range, timingStep: step }, entryStopped: true }
  }
  return { kind: 'range', range: timingInputRangeAt(template, project, target.range, anchor) ?? target.range }
}
