import { describe, expect, it } from 'vitest'
import {
  createDefaultProject, createKey, setEvent, setTimingSpecialEvent, setTimingReferenceAt, restoreTimingReferenceAt, setLinkedTimingReferenceRange,
  createProjectDocumentFromCutProject, parseProjectDocument, activeCutProjectFromDocument, addSheetRevisionToProjectDocument,
  applyCutTimelineFrameEdit, createProjectHistory, commitHistory, undoHistory, redoHistory,
} from './index'

describe('reference notation', () => {
  it('circles only explicit nonempty entries in selected tracks/role, replacing triangles and undoing atomically', () => {
    let source = createDefaultProject()
    for (const [role, track, frame, label] of [
      ['action', 'A', 1, '12'], ['action', 'A', 5, '12'], ['action', 'A', 9, 'あ'],
      ['action', 'B', 3, '2'], ['action', 'C', 1, '3'], ['cell', 'A', 1, '4'], ['action', 'A', 12, '5'],
    ] as const) {
      const created = createKey(source, track, label, 'manual', undefined, role)
      source = setEvent(created.project, track, frame, created.key.keyId, role)
    }
    for (const [frame, marker] of [[2, 'inbetween'], [4, 'reverse'], [6, 'blank']] as const) source = setTimingSpecialEvent(source, 'A', frame, marker, 'action')
    source = setTimingReferenceAt(setTimingReferenceAt(source, 'A', 9, 'action', true), 'A', 5, 'action', 'circle')
    const range = { role: 'action' as const, paperTracks: ['A', 'B'], frameStart: 1, frameEnd: 10 }
    const result = setLinkedTimingReferenceRange(source, range, 'circle')
    expect(result.logicalSheet.referenceMarks).toEqual([
      { sheetRole: 'action', paperTrack: 'A', frame: 9, shape: 'circle' },
      { sheetRole: 'action', paperTrack: 'A', frame: 1, shape: 'circle' },
      { sheetRole: 'action', paperTrack: 'A', frame: 5, shape: 'circle' },
      { sheetRole: 'action', paperTrack: 'B', frame: 3, shape: 'circle' },
    ])
    expect(result.logicalSheet.events).toBe(source.logicalSheet.events)
    expect(result.logicalSheet.keys).toBe(source.logicalSheet.keys)
    expect(result.bindings).toBe(source.bindings)
    expect(setLinkedTimingReferenceRange(result, range, 'circle')).toBe(result)
    expect(setLinkedTimingReferenceRange(source, { ...range, frameStart: 7, frameEnd: 8 }, 'circle')).toBe(source)
    const history = commitHistory(createProjectHistory(source), result)
    expect(undoHistory(history).present).toEqual(source)
    expect(redoHistory(undoHistory(history)).present).toEqual(result)
  })
  it('replaces a legacy hold annotation with the number’s own linked shape', () => {
    const created = createKey(createDefaultProject(), 'A', '123', 'manual', undefined, 'cell')
    const source = setEvent(setEvent(created.project, 'A', 1, created.key.keyId, 'cell'), 'A', 5, created.key.keyId, 'cell')
    let marked = setTimingReferenceAt(source, 'A', 1, 'cell', true)
    marked = restoreTimingReferenceAt(marked, 'A', 3, 'cell', 'circle')
    expect(marked.logicalSheet.events).toBe(source.logicalSheet.events)
    expect(marked.logicalSheet.keys).toBe(source.logicalSheet.keys)
    expect(marked.bindings).toBe(source.bindings)
    expect(marked.logicalSheet.referenceMarks?.map(mark => mark.frame)).toEqual([1, 5, 3])
    expect(setTimingReferenceAt(marked, 'A', 1, 'cell', true)).toBe(marked)
    const typed = setEvent(marked, 'A', 3, created.key.keyId, 'cell')
    expect(typed.logicalSheet.referenceMarks?.map(mark => [mark.frame, mark.shape ?? 'triangle']).sort()).toEqual([[1, 'triangle'], [3, 'triangle'], [5, 'triangle']])
    const cleared = setTimingReferenceAt(typed, 'A', 3, 'cell', false)
    expect(cleared.logicalSheet.events).toBe(typed.logicalSheet.events)
    const special = setTimingSpecialEvent(marked, 'A', 3, 'inbetween', 'cell')
    expect(special.logicalSheet.referenceMarks?.map(mark => mark.frame)).toEqual([1, 5])
    expect(setTimingReferenceAt(special, 'A', 3, 'cell', true)).toBe(special)
  })
  it('roundtrips through documents and revisions and undoes an entire range atomically', () => {
    const original = createDefaultProject()
    let marked = original
    for (const track of ['A', 'B']) for (const frame of [2, 3, 4]) marked = restoreTimingReferenceAt(marked, track, frame, 'action', true)
    const history = commitHistory(createProjectHistory(original), marked)
    expect(undoHistory(history).present.logicalSheet.referenceMarks).toEqual([])
    expect(redoHistory(undoHistory(history)).present.logicalSheet.referenceMarks).toHaveLength(6)
    const document = createProjectDocumentFromCutProject(marked)
    const restored = activeCutProjectFromDocument(parseProjectDocument(JSON.parse(JSON.stringify(document))))
    expect(restored.logicalSheet.referenceMarks).toEqual(marked.logicalSheet.referenceMarks)
    const duplicate = addSheetRevisionToProjectDocument(document, marked, { name: '複製', mode: 'duplicate' })
    expect(activeCutProjectFromDocument(duplicate).logicalSheet.referenceMarks).toEqual(marked.logicalSheet.referenceMarks)
    const blank = addSheetRevisionToProjectDocument(document, marked, { name: '新規', mode: 'blank' })
    expect(activeCutProjectFromDocument(blank).logicalSheet.referenceMarks).toEqual([])
  })
  it('shifts reference-only cells and removes deleted frames during cut ripple edits', () => {
    let source = createDefaultProject()
    for (const frame of [5, 6, 7]) source = restoreTimingReferenceAt(source, 'A', frame, 'cell', true)
    const inserted = applyCutTimelineFrameEdit(source, { kind: 'insert', atFrame: 6, frameCount: 3 })
    expect(inserted.logicalSheet.referenceMarks?.map(mark => mark.frame)).toEqual([5, 9, 10])
    expect(applyCutTimelineFrameEdit(inserted, { kind: 'delete', frameStart: 6, frameCount: 3 })).toEqual(source)
    const removed = applyCutTimelineFrameEdit(source, { kind: 'delete', frameStart: 5, frameCount: 2 })
    expect(removed.logicalSheet.referenceMarks?.map(mark => mark.frame)).toEqual([5])
  })
})
