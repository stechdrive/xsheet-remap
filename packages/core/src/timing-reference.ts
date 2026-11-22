import type { CutProject, PaperTrack, SheetTimingRole, TimingReferenceMark, TimingEnclosure } from './types'
import { DEFAULT_SHEET_TIMING_ROLE } from './project-constants'

export type TimingReferenceRange = { role: SheetTimingRole; paperTracks: readonly string[]; frameStart: number; frameEnd: number }

export function timingReferenceAddress(mark: { paperTrack: string; frame: number; sheetRole?: SheetTimingRole }): string {
  return JSON.stringify([mark.sheetRole ?? DEFAULT_SHEET_TIMING_ROLE, mark.paperTrack, mark.frame])
}

export function timingReferenceMap(marks: readonly TimingReferenceMark[] | undefined): Map<string, TimingEnclosure> {
  return new Map(marks?.map(mark => [timingReferenceAddress(mark), mark.shape ?? 'triangle']))
}

export function normalizeTimingReferenceMarks(value: unknown, tracks: readonly PaperTrack[]): TimingReferenceMark[] {
  const allowed = new Set(tracks.map(track => track.paperTrack))
  const marks = new Map<string, TimingReferenceMark>()
  if (!Array.isArray(value)) return []
  for (const input of value) {
    if (!input || typeof input !== 'object' || !allowed.has(input.paperTrack)
      || (input.sheetRole !== 'action' && input.sheetRole !== 'cell') || !Number.isSafeInteger(input.frame)) continue
    const mark: TimingReferenceMark = { paperTrack: input.paperTrack, sheetRole: input.sheetRole, frame: input.frame,
      ...(input.shape === 'circle' ? { shape: 'circle' } : {}) }
    marks.set(timingReferenceAddress(mark), mark)
  }
  return [...marks.values()]
}

export function clearTimingReferenceRange(project: CutProject, range: TimingReferenceRange): CutProject {
  const before = project.logicalSheet.referenceMarks ?? []
  const tracks = new Set(range.paperTracks)
  const after = before.filter(mark => mark.sheetRole !== range.role || !tracks.has(mark.paperTrack)
    || !(mark.frame >= range.frameStart && mark.frame <= range.frameEnd))
  return after.length === before.length ? project : { ...project, logicalSheet: { ...project.logicalSheet, referenceMarks: after } }
}

export function clearTimingReferenceAt(project: CutProject, paperTrack: string, frame: number, role: SheetTimingRole): CutProject {
  return clearTimingReferenceRange(project, { role, paperTracks: [paperTrack], frameStart: frame, frameEnd: frame })
}

/** Restore a single stored occurrence when relocating an existing legacy annotation. */
export function restoreTimingReferenceAt(project: CutProject, paperTrack: string, frame: number, sheetRole: SheetTimingRole, shape: TimingEnclosure | true): CutProject {
  const mark: TimingReferenceMark = { paperTrack, sheetRole, frame, ...(shape === 'circle' ? { shape } : {}) }
  const before = project.logicalSheet.referenceMarks ?? []
  const index = before.findIndex(item => item.paperTrack === paperTrack && item.sheetRole === sheetRole && item.frame === frame)
  if (index >= 0 && before[index]!.shape === mark.shape) return project
  const referenceMarks = index < 0 ? [...before, mark] : before.map((item, i) => i === index ? mark : item)
  return { ...project, logicalSheet: { ...project.logicalSheet, referenceMarks } }
}

export function mapTimingReferenceFrames(
  marks: TimingReferenceMark[] | undefined, transform: (mark: TimingReferenceMark) => number | null,
): TimingReferenceMark[] | undefined {
  return marks?.flatMap(mark => {
    const frame = transform(mark)
    return frame === null ? [] : [frame === mark.frame ? mark : { ...mark, frame }]
  })
}
