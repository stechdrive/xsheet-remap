import { describe, expect, it } from 'vitest'
import {
  activeCutProjectFromDocument, clearEvent, commitHistory, createDefaultProject, createKey,
  createProjectDocumentFromCutProject, createProjectHistory, parseProjectDocument, redoHistory, selectTimingProcess,
  setEvent, setLinkedTimingReferenceRange, restoreTimingReferenceAt, setTimingSpecialEvent, timingForProcess, undoHistory,
  updateSheetKeyDisplayLabel, type CutProject, type SheetTimingRole, type TimingEnclosure,
} from './index'

function write(project: CutProject, frame: number, label: string, track = 'A', role: SheetTimingRole = 'action', fallback?: TimingEnclosure) {
  const created = createKey(project, track, label, 'manual', label, role)
  return setEvent(created.project, track, frame, created.key.keyId, role, { defaultEnclosure: fallback })
}
function at(frame: number) {
  return { role: 'action' as const, paperTracks: ['A'], frameStart: frame, frameEnd: frame }
}
function marks(project: CutProject, process?: string) {
  const timing = process ? timingForProcess(project.logicalSheet, process) : project.logicalSheet
  return (timing.referenceMarks ?? []).map(mark => [mark.sheetRole, mark.paperTrack, mark.frame, mark.shape ?? 'triangle'])
    .sort((a, b) => Number(a[2]) - Number(b[2]))
}

describe('enclosures shared by sheet label', () => {
  it('sets, replaces and clears matching entries across processes as one undoable sheet edit', () => {
    const initial = createDefaultProject()
    const [base, correction] = initial.correctionLayers.map(layer => layer.layerId)
    let project: CutProject = { ...initial, logicalSheet: { ...initial.logicalSheet, processTimings: { activeProcessId: base, inactive: {} } } }
    project = write(write(write(project, -2, '6'), 4, 'あ'), 88, '6')
    project = write(write(write(project, 1, '6', 'B'), 1, '6', 'A', 'cell'), 9, '06')
    project = write(write(selectTimingProcess(project, correction), 5, '6'), 4, '別')
    project = setTimingSpecialEvent(project, 'A', 6, 'reverse', 'action')
    const source = selectTimingProcess(project, base)
    const enclose = (input: CutProject, frame: number, shape: TimingEnclosure | false) => setLinkedTimingReferenceRange(input, at(frame), shape)
    const circle = enclose(source, 88, 'circle')
    expect(marks(circle, base)).toEqual([['action', 'A', -2, 'circle'], ['action', 'A', 88, 'circle']])
    expect(marks(circle, correction)).toEqual([['action', 'A', 5, 'circle']])
    expect(circle.logicalSheet.events).toBe(source.logicalSheet.events)
    expect(timingForProcess(circle.logicalSheet, correction).events).toBe(timingForProcess(source.logicalSheet, correction).events)
    expect(circle.logicalSheet.keys).toBe(source.logicalSheet.keys)
    expect(circle.bindings).toBe(source.bindings)
    expect(enclose(circle, -2, 'circle')).toBe(circle)
    const other = write(selectTimingProcess(circle, correction), 17, '6')
    const drawing = other.logicalSheet.events.find(event => event.frame === 17)!
    const triangle = setEvent(other, 'A', 17, drawing.keyId, 'action', { enclosure: 'triangle', defaultEnclosure: 'circle' })
    expect(marks(triangle, base)).toEqual([['action', 'A', -2, 'triangle'], ['action', 'A', 88, 'triangle']])
    expect(marks(triangle, correction)).toEqual([['action', 'A', 5, 'triangle'], ['action', 'A', 17, 'triangle']])
    const restored = activeCutProjectFromDocument(parseProjectDocument(JSON.parse(JSON.stringify(createProjectDocumentFromCutProject(triangle)))))
    expect(marks(restored, base)).toEqual(marks(triangle, base))
    expect(marks(restored, correction)).toEqual(marks(triangle, correction))
    const cleared = enclose(restored, 88, false)
    expect(marks(cleared, base)).toEqual([])
    expect(marks(cleared, correction)).toEqual([])
    const history = commitHistory(createProjectHistory(restored), cleared)
    expect(undoHistory(history).present).toEqual(restored)
    expect(redoHistory(undoHistory(history)).present).toEqual(cleared)
  })

  it('never encloses isolated tick glyphs and keeps multi-character labels and distinct spellings eligible', () => {
    let project = createDefaultProject()
    const labels = ['○', '◯', '●', '○6', '6●', '06']
    labels.forEach((label, index) => { project = write(project, index + 1, label, 'A', 'action', 'circle') })
    const selected = setLinkedTimingReferenceRange(project, { ...at(1), frameEnd: 10 }, 'triangle')
    expect(marks(selected)).toEqual([4, 5, 6].map(frame => ['action', 'A', frame, 'triangle']))
  })

  it('ignores old standalone marks on entry, respects explicit shapes over defaults and drops a replaced occurrence', () => {
    let project = write(write(createDefaultProject(), 1, 'あ'), 4, 'い')
    expect(setLinkedTimingReferenceRange(project, at(8), 'triangle')).toBe(project)
    project = restoreTimingReferenceAt(project, 'A', 8, 'action', 'circle')
    project = setLinkedTimingReferenceRange(project, at(1), 'triangle')
    project = write(project, 8, 'あ', 'A', 'action', 'circle')
    project = write(project, 12, 'あ', 'A', 'action', 'circle')
    expect(marks(project)).toEqual([1, 8, 12].map(frame => ['action', 'A', frame, 'triangle']))
    project = write(project, 1, 'い')
    expect(marks(project)).toEqual([8, 12].map(frame => ['action', 'A', frame, 'triangle']))
    project = write(project, 8, 'い', 'A', 'action', 'circle')
    expect(marks(project)).toEqual([1, 4, 8].map(frame => ['action', 'A', frame, 'circle']).concat([['action', 'A', 12, 'triangle']]))
    project = setTimingSpecialEvent(project, 'A', 8, 'blank', 'action')
    project = clearEvent(project, 'A', 4, 'action')
    expect(marks(project)).toEqual([['action', 'A', 1, 'circle'], ['action', 'A', 12, 'triangle']])
  })

  it('preserves old mixed marks on read and resolves only the edited label on entry or explicit removal', () => {
    let project = write(write(write(write(createDefaultProject(), 1, '6'), 4, '6'), 7, '6'), 9, '別')
    project = restoreTimingReferenceAt(restoreTimingReferenceAt(project, 'A', 1, 'action', 'circle'), 'A', 4, 'action', 'triangle')
    project = restoreTimingReferenceAt(project, 'A', 10, 'action', 'circle')
    const restored = activeCutProjectFromDocument(parseProjectDocument(JSON.parse(JSON.stringify(createProjectDocumentFromCutProject(project)))))
    expect(marks(restored)).toEqual(marks(project))
    const unified = write(restored, 7, '6', 'A', 'action', 'circle')
    expect(marks(unified)).toEqual([['action', 'A', 1, 'triangle'], ['action', 'A', 4, 'triangle'], ['action', 'A', 7, 'triangle'], ['action', 'A', 10, 'circle']])
    expect(marks(setLinkedTimingReferenceRange(restored, at(7), false))).toEqual([['action', 'A', 10, 'circle']])
  })

  it('links renamed entries across processes without renaming the artwork or changing any timing', () => {
    const initial = createDefaultProject(), [base, correction] = initial.correctionLayers.map(layer => layer.layerId)
    const source = { ...initial, logicalSheet: { ...initial.logicalSheet, processTimings: { activeProcessId: base, inactive: {} } } }
    const baseMark = setLinkedTimingReferenceRange(write(source, 1, '6'), at(1), 'triangle')
    const other = write(selectTimingProcess(baseMark, correction), 8, '06')
    const renamed = updateSheetKeyDisplayLabel(other, other.logicalSheet.events[0]!.keyId, '6')
    expect(marks(renamed)).toEqual([['action', 'A', 8, 'triangle']])
    const keyId = renamed.logicalSheet.events[0]!.keyId
    const tick = updateSheetKeyDisplayLabel(renamed, keyId, '○')
    expect(marks(tick)).toEqual([])
    expect(marks(tick, base)).toEqual([['action', 'A', 1, 'triangle']])
    expect(marks(updateSheetKeyDisplayLabel(tick, keyId, '9'))).toEqual([])
    expect(renamed.bindings).toBe(other.bindings)
    expect(renamed.logicalSheet.events).toBe(other.logicalSheet.events)
  })
})
