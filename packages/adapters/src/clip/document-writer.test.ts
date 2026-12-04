import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { beforeAll, describe, expect, it } from 'vitest'
import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { activeCutProjectFromDocument, addClipLayers, buildClipRegistrationPlan, clipImportFolders, createClipNode, deleteClipLayer, openClipDocument, setEvent, updateActiveCutProjectInDocument, updateClipLayer, type CutGroupProjectDocument, type ClipRegistrationPlan } from '@xsheet-remap/core'
import { ClipContainer } from './test-support/container'
import { readClip } from './reader'
import { writeClip } from './writer'
import { writeLegacyClip } from './test-support/legacy'
import { clipSourceDataUrl } from './document-data'
import { readLayerPixels } from './test-support/layers'
import { readClipLayerPreview } from './preview'
import { ensureTrackLabelStorage } from './test-support/track-labels'
import { addClipImages, addOverlayPaperTrack, createDefaultProject, createProjectDocumentFromCutProject, ensureClipDocument } from '@xsheet-remap/core'
import { moveClipLayer, remapClipTracks, selectTimingProcess, sortClipCelsByName, suggestClipProcessColumns } from '@xsheet-remap/core'
import { clearEvent, setLinkedTimingReferenceRange, setTimingSpecialEvent, timingForProcess, updateSheetKeyDisplayLabel } from '@xsheet-remap/core'
import { openClipSession } from './session'
import { decodeProjectFileBytes, encodeProjectArchive } from '../projectArchive'

const require = createRequire(import.meta.url)
const seed = new Uint8Array(readFileSync(new URL('./blank.clip', import.meta.url)))
let SQL: SqlJsStatic
beforeAll(async () => { SQL = await initSqlJs({ wasmBinary: new Uint8Array(readFileSync(require.resolve('sql.js/dist/sql-wasm.wasm'))).buffer }) })
const canvas = { width: 32, height: 24, dpi: 150, basisWidth: 24, basisHeight: 16, offsetX: 0, offsetY: 0 }
const legacy: ClipRegistrationPlan = { projectId: 'preserve', folders: [{ id: 'A', name: 'A', path: ['LO'], cels: [{ name: '001', assetId: 'red' }, { name: '002' }] }],
  timelines: [24, 30].map((fps, i) => ({ id: `cut${i}`, name: `C00${i + 1}`, fps, duration: fps, tracks: [{ folderId: 'A', frames: [{ frame: 0, value: '001' }, { frame: 6, value: '002' }] }] })) }
const pixels = { width: 2, height: 2, channels: 4 as const, data: new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]) }
async function setup() {
  const original = await writeLegacyClip(SQL, seed, { plan: legacy, canvas, fit: 'crop', images: { red: pixels } })
  const data = await readClip(SQL, original.bytes, 'original.clip')
  const folder = clipImportFolders(data.nodes)[0]
  const document = openClipDocument(data, clipSourceDataUrl(original.bytes), { role: 'action', timelineIds: [data.timelines[0].id], columns: [{ layerId: folder.id, name: 'A' }] })
  return { original, document, data, folder }
}
function save(document: CutGroupProjectDocument, images = {}) { return writeClip(SQL, seed, { plan: buildClipRegistrationPlan(document, 'action'), canvas: document.clipDocument!.canvas, fit: 'crop', images }) }
function change(document: CutGroupProjectDocument, fn: (project: ReturnType<typeof activeCutProjectFromDocument>) => ReturnType<typeof activeCutProjectFromDocument>) { return updateActiveCutProjectInDocument(document, fn(activeCutProjectFromDocument(document))) }

describe('editable CLIP document preservation', () => {
  it.each(['action', 'cell'] as const)('round trips native ticks in %s, including held and repeated named cels, edits and an unselected cut', async role => {
    const frames = [{ frame: 0, value: '目閉じ' }, { frame: 6, value: '目閉じ' }, { frame: 12, value: '002' }]
    const ticks = [{ frame: 0, kind: 'reverse' }, { frame: 2, kind: 'inbetween' }, { frame: 6, kind: 'reverse' }, { frame: 8, kind: 'reverse' }, { frame: 20, kind: 'inbetween' }] as const
    const plan: ClipRegistrationPlan = { ...legacy, folders: [{ ...legacy.folders[0], cels: [{ name: '目閉じ' }, { name: '002' }] }],
      timelines: legacy.timelines.map(timeline => ({ ...timeline, tracks: [{ folderId: 'A', frames, labels: [...ticks] }] })) }
    const generated = await writeLegacyClip(SQL, seed, { plan, canvas, images: {}, fit: 'crop' })
    const fixture = new ClipContainer(SQL, generated.bytes)
    let bytes: Uint8Array
    try {
      const first = fixture.rows('TimeLine')[0]
      fixture.update('TimeLine', first.MainId, { StartFrame: 2 })
      bytes = fixture.bytes()
    } finally { fixture.close() }
    const data = await readClip(SQL, bytes, 'ticks.clip'), folder = clipImportFolders(data.nodes)[0]
    const time = data.timelines.find(item => item.startFrame === 2)!
    const doc = openClipDocument(data, clipSourceDataUrl(bytes), { role, timelineIds: [time.id], columns: [{ layerId: folder.id, name: 'A' }] })
    const write = (doc: CutGroupProjectDocument) => writeClip(SQL, seed, { plan: buildClipRegistrationPlan(doc, role), canvas, images: {}, fit: 'crop' })
    expect((await write(doc)).bytes).toEqual(bytes)
    const project = activeCutProjectFromDocument(doc), origin = project.logicalSheet.frameOrigin
    expect(project.logicalSheet.events.map(e => [e.frame - origin, e.valueKind, e.sheetRole])).toEqual([
      [-2, 'cell', role], [0, 'inbetween', role], [4, 'cell', role], [6, 'reverse', role], [10, 'cell', role], [18, 'inbetween', role],
    ])
    expect(project.logicalSheet.keys.map(key => key.displayLabel)).toEqual(['目閉じ', '002'])
    let edited = clearEvent(project, 'A', origin, role)
    edited = clearEvent(edited, 'A', origin + 6, role)
    edited = setTimingSpecialEvent(edited, 'A', origin + 7, 'reverse', role)
    edited = setTimingSpecialEvent(edited, 'A', origin + 18, 'reverse', role)
    edited = setTimingSpecialEvent(edited, 'A', origin + 3, 'inbetween', role)
    const archive = await encodeProjectArchive(updateActiveCutProjectInDocument(doc, edited))
    const result = await write((await decodeProjectFileBytes(archive)).document)
    const actual = openClipSession(SQL, result.bytes), original = openClipSession(SQL, bytes)
    try {
      for (const timeline of original.document.timelines) {
        const before = timeline.tracks.find(t => t.layerId === folder.id)!
        const after = actual.document.timelines.find(t => t.id === timeline.id)!.tracks.find(t => t.id === before.id)!
        expect(actual.copyBinary(after.primary!)).toEqual(original.copyBinary(before.primary!))
        expect(actual.copyBinary(after.secondary!)).toEqual(original.copyBinary(before.secondary!))
        if (timeline.id === time.id) expect(after.labels.map(l => [l.frame, l.type])).toEqual([[0, 2], [5, 1], [6, 2], [9, 2], [20, 2]])
        else expect(after.labels).toEqual(before.labels)
      }
    } finally { original.dispose(); actual.dispose() }
    const reopened = await readClip(SQL, result.bytes, 'edited.clip')
    const reopenedDoc = openClipDocument(reopened, clipSourceDataUrl(result.bytes), { role, timelineIds: [time.id], columns: [{ layerId: folder.id, name: 'A' }] })
    const reopenedProject = activeCutProjectFromDocument(reopenedDoc)
    expect(reopenedProject.logicalSheet.events.map(e => [e.frame - origin, e.valueKind])).toEqual([
      [-2, 'cell'], [3, 'inbetween'], [4, 'cell'], [7, 'reverse'], [10, 'cell'], [18, 'reverse'],
    ])
    // Removing the repeated cel must not reveal the tick the sheet skipped there.
    const cleared = await write(updateActiveCutProjectInDocument(reopenedDoc, clearEvent(reopenedProject, 'A', origin + 4, role)))
    const clearedTrack = (await readClip(SQL, cleared.bytes, 'cleared.clip')).timelines.find(t => t.id === time.id)!.tracks.find(t => t.layerId === folder.id)!
    expect(clearedTrack.labels?.some(l => l.frame === 4)).toBe(false)
  })

  it('edits a tick at a carried boundary without rebuilding a split native cel track', async () => {
    const { original, folder, data } = await setup()
    const session = openClipSession(SQL, original.bytes), timelineId = data.timelines[0].id
    const track = session.document.timelines.find(t => t.id === timelineId)!.tracks.find(t => t.layerId === folder.id)!
    let bytes: Uint8Array
    try {
      const plan = await session.planEdits([
        { type: 'splitTrackClip', trackId: track.id, clipIndex: 0, frame: 9 },
        { type: 'trimTrackClip', trackId: track.id, clipIndex: 1, startFrame: 11, endFrame: 24 },
        { type: 'setTrackLabel', trackId: track.id, frame: 11, kind: 'inbetween' },
      ])
      expect(plan.allowed).toBe(true)
      bytes = (await session.save(plan)).bytes
    } finally { session.dispose() }
    const parsed = await readClip(SQL, bytes, 'split.clip')
    const document = openClipDocument(parsed, clipSourceDataUrl(bytes), { timelineIds: [timelineId], role: 'action', columns: [{ layerId: folder.id, name: 'A' }] })
    const project = activeCutProjectFromDocument(document), frame = project.logicalSheet.frameOrigin + 11
    expect(project.logicalSheet.events.filter(e => e.frame === frame).map(e => e.valueKind)).toEqual(['inbetween'])
    const saved = await save(change(document, p => setTimingSpecialEvent(p, 'A', frame, 'reverse', 'action')))
    const before = openClipSession(SQL, bytes), after = openClipSession(SQL, saved.bytes)
    try {
      const source = before.document.timelines[0].tracks.find(t => t.id === track.id)!
      const output = after.document.timelines[0].tracks.find(t => t.id === track.id)!
      expect(after.copyBinary(output.primary!)).toEqual(before.copyBinary(source.primary!))
      expect(after.copyBinary(output.secondary!)).toEqual(before.copyBinary(source.secondary!))
      expect(output.labels).toEqual([{ ...source.labels[0], type: 2 }])
    } finally { before.dispose(); after.dispose() }
  })

  it('changes a key in the second native clip and retains the first interval and its cel keys', async () => {
    const { original, folder, data } = await setup()
    const timelineId = data.timelines[0].id, source = openClipSession(SQL,original.bytes)
    const track = source.document.timelines[0].tracks.find(t=>t.layerId===folder.id)!
    const plan = await source.planEdits([{type:'splitTrackClip',trackId:track.id,clipIndex:0,frame:9}])
    expect(plan.allowed).toBe(true)
    const bytes=(await source.save(plan)).bytes
    source.dispose()
    const parsed=await readClip(SQL,bytes,'split.clip')
    const doc=openClipDocument(parsed,clipSourceDataUrl(bytes),{timelineIds:[timelineId],role:'action',columns:[{layerId:folder.id,name:'A'}]})
    const { setTrackExposure }=await import('@xsheet-remap/core')
    const value=parsed.timelines[0].tracks.find(t=>t.layerId===folder.id)!.frames.find(k=>k.value!==null)!.value
    const edited=await save(change(doc,p=>setTrackExposure(p,doc.activeCutId,folder.id,'action',15,value)))
    const before=openClipSession(SQL,bytes),after=openClipSession(SQL,edited.bytes)
    try {
      for(const mixer of ['primary','secondary'] as const) {
        const a=before.readKeyframes(track.id,mixer).clips,b=after.readKeyframes(track.id,mixer).clips
        expect(b[0]).toEqual(a[0])
        expect(b.map(c=>[c.startFrame,c.endFrame])).toEqual(a.map(c=>[c.startFrame,c.endFrame]))
      }
      expect(after.readCelTrack(track.id)).toContainEqual({frame:15,value})
    } finally { before.dispose();after.dispose() }
  })

  it('round trips a marker-only first frame and preserves ticks an older project never imported', async () => {
    const plan: ClipRegistrationPlan = { ...legacy, timelines: [{ ...legacy.timelines[0],
      tracks: [{ folderId: 'A', frames: [], labels: [{ frame: 0, kind: 'inbetween' }, { frame: 4, kind: 'reverse' }] }] }] }
    const source = await writeClip(SQL, seed, { plan, canvas, fit: 'crop', images: {} })
    const parsed = await readClip(SQL, source.bytes, 'ticks.clip'), folder = clipImportFolders(parsed.nodes)[0]
    const options = { timelineIds: [parsed.timelines[0].id], role: 'action' as const, columns: [{ layerId: folder.id, name: 'A' }] }
    const doc = openClipDocument(parsed, clipSourceDataUrl(source.bytes), options)
    expect(activeCutProjectFromDocument(doc).logicalSheet.events.map(e => [e.frame, e.valueKind])).toEqual([[1, 'inbetween'], [5, 'reverse']])
    const cleared = await save(change(doc, p => clearEvent(p, 'A', 1, 'action')))
    const current = (await readClip(SQL, cleared.bytes, 'cleared.clip')).timelines[0].tracks.find(t => t.layerId === folder.id)!
    expect(current.frames).toEqual([{ frame: 0, value: null }])
    expect(current.labels).toEqual([{ frame: 4, kind: 'reverse' }])
    const legacyData = structuredClone(parsed)
    for (const track of legacyData.timelines[0].tracks) delete track.labels
    const oldDoc = openClipDocument(legacyData, clipSourceDataUrl(source.bytes), options)
    const extended = await save(change(oldDoc, p => setTimingSpecialEvent(p, 'A', 9, 'inbetween', 'action')))
    const track = (await readClip(SQL, extended.bytes, 'extended.clip')).timelines[0].tracks.find(t => t.layerId === folder.id)!
    expect(track.labels).toEqual([{ frame: 0, kind: 'inbetween' }, { frame: 4, kind: 'reverse' }, { frame: 8, kind: 'inbetween' }])
  })

  it('keeps two separately registered drawings and their native timings byte-identical after linked sheet enclosure edits', async () => {
    const sources = [
      { id: 'base', process: '作画', cel: 'scan-original', frames: [0, 8], rgba: [240, 16, 32, 255] },
      { id: 'fix', process: '修正', cel: 'redraw-fix', frames: [2, 12], rgba: [12, 48, 230, 255] },
    ]
    const plan: ClipRegistrationPlan = {
      projectId: 'enclosures',
      folders: sources.map(s => ({ id: s.id, name: 'A', path: [s.process], cels: [{ name: s.cel, assetId: s.id }] })),
      timelines: [{ id: 'cut', name: 'C001', fps: 24, duration: 24, tracks: sources.map(s => ({
        folderId: s.id, frames: s.frames.map(frame => ({ frame, value: s.cel })),
      })) }],
    }
    const images = Object.fromEntries(sources.map(s => [s.id, { width: 1, height: 1, channels: 4 as const, data: Uint8Array.from(s.rgba) }]))
    const original = await writeClip(SQL, seed, { plan, canvas, fit: 'crop', images })
    const parsed = await readClip(SQL, original.bytes, 'two-processes.clip')
    const folders = clipImportFolders(parsed.nodes)
    const document = openClipDocument(parsed, clipSourceDataUrl(original.bytes), { role: 'action', timelineIds: [parsed.timelines[0].id],
      columns: suggestClipProcessColumns(parsed, folders.map(folder => folder.id)) })
    let project = activeCutProjectFromDocument(document)
    for (const key of project.logicalSheet.keys) project = updateSheetKeyDisplayLabel(project, key.keyId, '6')
    const baseline = updateActiveCutProjectInDocument(document, project)
    const range = { role: 'action' as const, paperTracks: ['A'], frameStart: 1, frameEnd: 1 }
    const [baseId, fixId] = sources.map(s => project.correctionLayers.find(layer => layer.label.split('／').at(-1) === s.process)!.layerId)
    const base = selectTimingProcess(project, baseId)
    const marked = setLinkedTimingReferenceRange(base, range, 'circle')
    const triangle = setLinkedTimingReferenceRange(selectTimingProcess(marked, fixId), { ...range, frameStart: 13, frameEnd: 13 }, 'triangle')
    for (const [i, id] of [baseId, fixId].entries()) {
      expect(timingForProcess(triangle.logicalSheet, id).referenceMarks).toEqual(sources[i].frames.map(frame => ({
        paperTrack: 'A', sheetRole: 'action', frame: frame + 1,
      })))
    }
    expect(triangle.bindings).toBe(base.bindings)
    const edited = updateActiveCutProjectInDocument(document, triangle)
    expect(buildClipRegistrationPlan(edited, 'action')).toEqual(buildClipRegistrationPlan(baseline, 'action'))
    const { document: restored } = await decodeProjectFileBytes(await encodeProjectArchive(edited))
    const restoredSheet = activeCutProjectFromDocument(restored).logicalSheet
    for (const id of [baseId, fixId]) expect(timingForProcess(restoredSheet, id).referenceMarks).toEqual(timingForProcess(triangle.logicalSheet, id).referenceMarks)
    const saved = await save(restored)
    expect(saved.bytes).toEqual(original.bytes)
    const reopened = await readClip(SQL, saved.bytes, 'enclosed.clip')
    expect(reopened.timelines).toEqual(parsed.timelines)
    const container = new ClipContainer(SQL, saved.bytes)
    try {
      for (const source of sources) {
        const node = reopened.layers!.find(layer => layer.name === source.cel)!
        const raster = readLayerPixels(container, container.row('Layer', node.sourceLayerId!))
        const offset = (Math.ceil((canvas.height - 1) / 2) * raster.width + Math.ceil((canvas.width - 1) / 2)) * 4
        expect([...raster.data.slice(offset, offset + 4)]).toEqual(source.rgba)
      }
    } finally { container.close() }
  })

  it('inserts differently sized document images with their original pixels and integer centering', async () => {
    const { document, folder } = await setup()
    const changed = change(document, project => addClipLayers(project, [
      { ...createClipNode('small', 'raster', folder.id, 'small'), assetId: 'small' },
      { ...createClipNode('large', 'raster', folder.id, 'large'), assetId: 'large' },
    ]))
    const small = { width: 1, height: 1, channels: 4 as const, data: new Uint8Array([10, 20, 30, 255]) }
    const result = await save(changed, { small, large: pixels }), clip = new ClipContainer(SQL, result.bytes)
    try {
      for (const [name, expected] of [['small', small], ['large', pixels]] as const) {
        const actual = readLayerPixels(clip, clip.rows('Layer').find(layer => layer.LayerName === name)!)
        const x = Math.ceil((canvas.width - expected.width) / 2), y = Math.ceil((canvas.height - expected.height) / 2)
        for (let row = 0; row < expected.height; row++) expect(actual.data.slice(((y + row) * actual.width + x) * 4, ((y + row) * actual.width + x + expected.width) * 4))
          .toEqual(expected.data.slice(row * expected.width * 4, (row + 1) * expected.width * 4))
      }
    } finally { clip.close() }
  })
  it('moves a legacy static image into an animation folder without losing its pixels or unrelated tracks', async () => {
    const { document, folder } = await setup()
    const withStatic = change(document, project => addClipLayers(project, [{ ...createClipNode('BOOK', 'raster', null, 'book'), assetId: 'book' }]))
    const old = await writeLegacyClip(SQL, seed, { plan: buildClipRegistrationPlan(withStatic, 'action'), canvas, fit: 'crop', images: { book: pixels } })
    const data = await readClip(SQL, old.bytes, 'static.clip'), book = data.layers!.find(layer => layer.name === 'BOOK')!
    const reopened = openClipDocument(data, clipSourceDataUrl(old.bytes), { role: 'action', timelineIds: [data.timelines[0].id], columns: [{ layerId: folder.id, name: 'A' }] })
    const result = await save(change(reopened, project => moveClipLayer(project, book.id, folder.id)))
    const after = await readClip(SQL, result.bytes, 'moved.clip')
    expect(after.layers!.find(layer => layer.id === book.id)?.parentId).toBe(folder.id)
    // Moving the static layer into a cel detaches its own property track.
    expect(after.timelines).toEqual(data.timelines.map(time => ({ ...time,
      motionTracks: time.motionTracks?.filter(track => track.layerId !== book.id) })))
    const before = new ClipContainer(SQL, old.bytes), saved = new ClipContainer(SQL, result.bytes)
    try { expect(readLayerPixels(saved, saved.row('Layer', book.sourceLayerId!))).toEqual(readLayerPixels(before, before.row('Layer', book.sourceLayerId!))) }
    finally { before.close(); saved.close() }
  })
  it('writes natural cel order without changing source pixels, bindings or any timeline, and retains it on reopen', async () => {
    const { original, document, folder, data } = await setup()
    const withTen = change(document, project => addClipLayers(project, [createClipNode('010', 'folder', folder.id, 'ten'),
      createClipNode('線', 'raster', 'ten', 'line'), createClipNode('色', 'raster', 'ten', 'color')]))
    const sorted = change(withTen, project => sortClipCelsByName(project, folder.id, 'descending'))
    const result = await save(sorted), parsed = await readClip(SQL, result.bytes, 'sorted.clip')
    expect(parsed.layers!.filter(node => node.parentId === folder.id).map(node => node.name)).toEqual(['010', '002', '001'])
    const ten = parsed.layers!.find(node => node.name === '010')!
    expect(parsed.layers!.filter(node => node.parentId === ten.id).map(node => node.name)).toEqual(['線', '色'])
    expect(parsed.timelines).toEqual(data.timelines)
    const before = new ClipContainer(SQL, original.bytes), after = new ClipContainer(SQL, result.bytes)
    try {
      expect(after.rows('Track')).toEqual(before.rows('Track'))
      const raster = before.rows('Layer').find(row => row.LayerName === '001')!
      expect(readLayerPixels(after, after.row('Layer', raster.MainId))).toEqual(readLayerPixels(before, raster))
    } finally { before.close(); after.close() }
    const reopened = openClipDocument(parsed, clipSourceDataUrl(result.bytes), { role: 'action', timelineIds: [parsed.timelines[0].id], columns: [{ layerId: folder.id, name: 'A' }] })
    expect((await save(reopened)).bytes).toEqual(result.bytes)
    const ascending = await save(change(reopened, project => sortClipCelsByName(project, folder.id, 'ascending')))
    const asc = await readClip(SQL, ascending.bytes, 'ascending.clip')
    expect(asc.layers!.filter(node => node.parentId === folder.id).map(node => node.name)).toEqual(['001', '002', '010'])
    expect(asc.timelines).toEqual(data.timelines)
  })

  it('writes only assigned correction images on the common sheet and reopens their sparse exposures', async () => {
    let project = ensureClipDocument(createDefaultProject())
    const base = project.correctionLayers[0].layerId, correction = project.correctionLayers[1].layerId
    for (let i = 1; i <= 3; i++) project = addClipImages(project, null, [{ name: `scan-${i}.png`, assetId: 'red', imageDataUrl: 'data:image/png;base64,AA==' }], { paperTrack: 'A', frame: 1 + (i - 1) * 4, role: 'action', processId: base })
    project = addClipImages(project, null, [{ name: 'fix.png', assetId: 'red', imageDataUrl: 'data:image/png;base64,AA==' }], { paperTrack: 'A', frame: 5, role: 'action', processId: correction })
    project = { ...project, clipDocument: { ...project.clipDocument!, canvas } }
    const result = await save(createProjectDocumentFromCutProject(project), { red: pixels })
    const data = await readClip(SQL, result.bytes, 'sparse.clip')
    const baseFolder = clipImportFolders(data.nodes).find(folder => folder.name === 'A' && folder.path.includes('作画'))!
    expect(data.layers!.filter(node => node.parentId === baseFolder.id).map(node => node.name)).toEqual(['scan-3', 'scan-2', 'scan-1'])
    const folder = clipImportFolders(data.nodes).find(folder => folder.name === 'A' && folder.path.includes('演出'))!
    expect(data.layers!.filter(node => node.parentId === folder.id).map(node => node.name)).toEqual(['fix'])
    expect(data.timelines[0].tracks.find(track => track.layerId === folder.id)!.frames).toEqual([{ frame: 0, value: null }, { frame: 4, value: 'fix' }, { frame: 8, value: null }])
    const reopened = openClipDocument(data, clipSourceDataUrl(result.bytes), { role: 'action', timelineIds: [data.timelines[0].id], columns: suggestClipProcessColumns(data, clipImportFolders(data.nodes).map(folder => folder.id)) })
    expect((await save(reopened)).bytes).toEqual(result.bytes)
  })

  it('exports the default process palette and inserts new columns in native stacking order', async () => {
    const project = addOverlayPaperTrack(ensureClipDocument(createDefaultProject()), { paperTrack: 'J', insertAfterPaperTrack: 'I' }).project
    const result = await save(createProjectDocumentFromCutProject({ ...project, clipDocument: { ...project.clipDocument!, canvas } }))
    const data = await readClip(SQL, result.bytes, 'defaults.clip')
    const expected = [undefined, '#fbece6', '#dce4f1', '#fcf9cf', '#eaf6d5', '#ffddaa']
    for (const [index, process] of project.correctionLayers.entries()) {
      const folder = data.layers!.find(node => node.name === process.label)!
      expect(folder.labelColor).toBe(expected[index])
      const children = data.layers!.filter(node => node.parentId === folder.id)
      expect(children.map(node => node.name)).toEqual('JIHGFEDCBA'.split(''))
      expect(children.every(node => node.kind === 'animation' && node.labelColor === undefined)).toBe(true)
    }
    const reopened = openClipDocument(data, clipSourceDataUrl(result.bytes), { role: 'action', timelineIds: [], columns: [] })
    expect((await save(reopened)).bytes).toEqual(result.bytes)
  })

  it('adds a column inside imported process parents without moving source folders or changing their timing', async () => {
    const plan: ClipRegistrationPlan = { ...legacy, folders: ['作画', '修正'].map((name, index) => ({ ...legacy.folders[0], id: `a${index}`, path: ['LO', name] })), timelines: legacy.timelines.map(timeline => ({ ...timeline, tracks: [0, 1].map(index => ({ ...timeline.tracks[0], folderId: `a${index}` })) })) }
    const original = await writeClip(SQL, seed, { plan, canvas, fit: 'crop', images: { red: pixels } })
    const data = await readClip(SQL, original.bytes, 'nested.clip'), folders = clipImportFolders(data.nodes)
    const document = openClipDocument(data, clipSourceDataUrl(original.bytes), { timelineIds: [data.timelines[0].id], role: 'action', columns: suggestClipProcessColumns(data, folders.map(folder => folder.id)) })
    const added = change(document, project => addOverlayPaperTrack(project, { paperTrack: 'J', insertAfterPaperTrack: 'A' }).project)
    const parsed = await readClip(SQL, (await save(added)).bytes, 'added.clip')
    expect(parsed.layers!.filter(node => data.layers!.some(original => original.id === node.id))).toEqual(data.layers)
    for (const folder of folders) {
      const originalFolder = data.layers!.find(node => node.id === folder.id)!
      expect(parsed.layers!.filter(node => node.parentId === originalFolder.parentId).map(node => node.name)).toEqual(['J', 'A'])
      expect(parsed.timelines.map(timeline => timeline.tracks.find(track => track.layerId === folder.id)))
        .toEqual(data.timelines.map(timeline => timeline.tracks.find(track => track.layerId === folder.id)))
    }
  })

  it('round trips nested process folders on one paper column with independent timing and untouched tracks', async () => {
    const plan: ClipRegistrationPlan = { ...legacy, folders: ['作画', '修正'].map((name, index) => ({ ...legacy.folders[0], id: `a${index}`, path: ['LO', name] })), timelines: legacy.timelines.map(timeline => ({ ...timeline, tracks: [0, 1].map(index => ({ folderId: `a${index}`, frames: [{ frame: 0, value: '001' }, { frame: index ? 8 : 4, value: '002' }] })) })) }
    const original = await writeClip(SQL, seed, { plan, canvas, fit: 'crop', images: { red: pixels } })
    const data = await readClip(SQL, original.bytes, 'nested.clip'), folders = clipImportFolders(data.nodes)
    const columns = suggestClipProcessColumns(data, folders.map(folder => folder.id))
    const document = openClipDocument(data, clipSourceDataUrl(original.bytes), { timelineIds: [data.timelines[0].id], role: 'action', columns })
    expect((await save(document)).bytes).toEqual(original.bytes)
    const [first, second] = document.clipDocument!.targets
    const remapped = remapClipTracks(document, [{ folderId: first.folderId, slotId: second.slotId }, { folderId: second.folderId, slotId: first.slotId }])
    expect((await save(remapped)).bytes).toEqual(original.bytes)
    const project = activeCutProjectFromDocument(document), process = project.correctionLayers.find(layer => layer.label === 'xsheet-remap／LO／作画')!
    const selected = selectTimingProcess(project, process.layerId)
    const changed = updateActiveCutProjectInDocument(document, setEvent(selected, 'A', 13, selected.logicalSheet.events[0].keyId, 'action'))
    const edited = await save(changed), parsed = await readClip(SQL, edited.bytes, 'edited.clip')
    const folder = folders.find(folder => folder.path.join('／') === 'xsheet-remap／LO／作画／A')!
    const other = folders.find(item => item.id !== folder.id)!
    expect(parsed.timelines[0].tracks.find(track => track.layerId === folder.id)!.frames).toEqual([{ frame: 0, value: '001' }, { frame: 4, value: '002' }, { frame: 12, value: '001' }])
    expect(parsed.timelines[0].tracks.find(track => track.layerId === other.id)).toEqual(data.timelines[0].tracks.find(track => track.layerId === other.id))
    expect(parsed.timelines[1]).toEqual(data.timelines[1])
    expect(parsed.layers).toEqual(data.layers)
    const reopened = openClipDocument(parsed, clipSourceDataUrl(edited.bytes), { timelineIds: [parsed.timelines[0].id], role: 'action', columns })
    expect((await save(reopened)).bytes).toEqual(edited.bytes)
  })
  it('creates a complete new document from the bundled seed, including pixels, static layers and timing', async () => {
    const project = ensureClipDocument(createDefaultProject())
    const slot = project.cspTrackSlots.find(slot => slot.slotId === project.clipDocument!.targets[0].slotId)!
    const input = [{ name: '001.png', assetId: 'red', imageDataUrl: 'data:image/png;base64,AA==' }]
    const withCel = addClipImages(project, null, input, { paperTrack: slot.paperTrack, frame: 1, role: 'action', processId: slot.correctionLayerId! })
    const withBook = addClipImages(withCel, null, [{ ...input[0], name: 'BOOK.png' }])
    const document = createProjectDocumentFromCutProject({ ...withBook, clipDocument: { ...withBook.clipDocument!, canvas } })
    const result = await save(document, { red: pixels })
    const data = await readClip(SQL, result.bytes, 'new.clip')
    expect(data.canvas).toEqual(canvas)
    expect(data.layers!.find(layer => layer.name === 'BOOK')).toMatchObject({ kind: 'raster', parentId: null })
    expect(data.timelines[0].tracks.some(track => track.frames.some(frame => frame.value === '001'))).toBe(true)
  })
  it('preserves native labels through timing changes and merges new sheet markers without overwriting unknown labels', async () => {
    const { original, folder } = await setup()
    const clip = new ClipContainer(SQL, original.bytes)
    let source: Uint8Array, trackId: number, labelId: number
    try {
      ensureTrackLabelStorage(clip)
      const track = clip.rows('Track').find(row => row.TrackKind === 2000)!
      trackId = Number(track.MainId)
      const label = clip.insert('TimeLineLabel', {}, { BankId: track.BankId, ItemId: track.ItemId, TrackId: track.MainId, LabelNextIndex: 0, LabelName: 'native note', LabelFrame: 3, LabelType: 99, LabelLength: 2 })
      labelId = Number(label.MainId)
      clip.update('Track', track.MainId, { TrackLabelFirstIndex: label.MainId }); source = clip.bytes()
    } finally { clip.close() }
    const data = await readClip(SQL, source!, 'labels.clip')
    const document = openClipDocument(data, clipSourceDataUrl(source!), { role: 'action', timelineIds: [data.timelines[0].id], columns: [{ layerId: folder.id, name: 'A' }] })
    const changed = change(document, project => setEvent(project, 'A', project.logicalSheet.frameOrigin + 12, project.bindings[0].keyId, 'action'))
    const saved = await save(changed), before = new ClipContainer(SQL, source!), after = new ClipContainer(SQL, saved.bytes)
    try { expect(after.rows('TimeLineLabel')).toEqual(before.rows('TimeLineLabel')) } finally { before.close(); after.close() }
    const plan = buildClipRegistrationPlan(changed, 'action')
    plan.timelines[0].tracks[0].labels = [{ frame: 5, kind: 'reverse' }]
    const merged = await writeClip(SQL, seed, { plan, canvas, fit: 'crop', images: {} }), result = new ClipContainer(SQL, merged.bytes)
    try {
      expect(result.row('Track', trackId!).TrackLabelFirstIndex).toBe(labelId!)
      const native = result.row('TimeLineLabel', labelId!)
      expect(native).toMatchObject({ LabelName: 'native note', LabelFrame: 3, LabelType: 99, LabelLength: 2 })
      expect(result.row('TimeLineLabel', native.LabelNextIndex)).toMatchObject({ LabelFrame: 5, LabelType: 2, LabelNextIndex: 0 })
    } finally { result.close() }
    plan.timelines[0].tracks[0].labels = [{ frame: 3, kind: 'reverse' }]
    await expect(writeClip(SQL, seed, { plan, canvas, fit: 'crop', images: {} })).rejects.toThrow('既存ラベル')
  })
  it('retains mask visibility bits when changing the eye flag', async () => {
    const clip = new ClipContainer(SQL, seed)
    let bytes: Uint8Array, sourceId: number
    try {
      const row = clip.rows('Layer').find(layer => layer.LayerType === 1)!
      sourceId = Number(row.MainId); clip.update('Layer', sourceId, { LayerVisibility: 7 }); bytes = clip.bytes()
    } finally { clip.close() }
    const data = await readClip(SQL, bytes!, 'mask.clip')
    const document = openClipDocument(data, clipSourceDataUrl(bytes!), { timelineIds: [], role: 'action', columns: [] })
    const layer = data.layers!.find(layer => layer.sourceLayerId === sourceId!)!
    const result = await save(change(document, project => updateClipLayer(project, layer.id, { visible: false })))
    const edited = new ClipContainer(SQL, result.bytes)
    try { expect(edited.row('Layer', sourceId!).LayerVisibility).toBe(6) } finally { edited.close() }
    expect((await readClip(SQL, result.bytes, 'edited.clip')).layers!.find(node => node.id === layer.id)?.visible).toBe(false)
  })
  it('maps selected timeline IDs in native order regardless of checkbox selection order', async () => {
    const { original, data, folder } = await setup()
    const document = openClipDocument(data, clipSourceDataUrl(original.bytes), { timelineIds: data.timelines.map(timeline => timeline.id).reverse(), role: 'action', columns: [{ layerId: folder.id, name: 'A' }] })
    expect(document.cuts.map(cut => document.clipDocument!.timelineIds![cut.cutId])).toEqual(data.timelines.map(timeline => timeline.id))
    expect((await save(document)).bytes).toEqual(original.bytes)
  })
  it('returns byte-identical source when opened and saved without edits, including unselected timelines', async () => {
    const { original, document } = await setup()
    expect((await save(document)).bytes).toEqual(original.bytes)
  })
  it('preserves original raster bytes and all tracks when only folder appearance changes', async () => {
    const { original, document, folder } = await setup()
    const result = await save(change(document, project => updateClipLayer(project, folder.id, { opacity: .5, blendMode: 2, visible: false })))
    const before = new ClipContainer(SQL, original.bytes), after = new ClipContainer(SQL, result.bytes)
    try {
      expect(after.rows('Track')).toEqual(before.rows('Track'))
      expect(after.rows('TimeLine')).toEqual(before.rows('TimeLine'))
      const layer = before.rows('Layer').find(row => row.LayerName === '001')!
      expect(readLayerPixels(after, after.row('Layer', layer.MainId))).toEqual(readLayerPixels(before, layer))
      expect((await readClip(SQL, result.bytes, 'edited.clip')).layers!.find(node => node.id === folder.id)).toMatchObject({ opacity: .5, blendMode: 2, visible: false })
    } finally { before.close(); after.close() }
  })
  it('inserts a normal static material with pixels without generating an animation folder', async () => {
    const { document, folder } = await setup()
    const materialFolder = createClipNode('BOOK', 'folder', null), image = { ...createClipNode('book', 'raster', materialFolder.id), assetId: 'book' }
    const result = await save(change(document, project => addClipLayers(project, [materialFolder, image])), { [image.id]: pixels })
    const parsed = await readClip(SQL, result.bytes, 'edited.clip')
    expect(clipImportFolders(parsed.nodes).map(node => node.id)).toEqual([folder.id])
    const clip = new ClipContainer(SQL, result.bytes)
    try {
      const layer = clip.rows('Layer').find(row => row.LayerName === 'book')!
      expect(layer.AnimationFolder).toBe(0)
      const actual = readLayerPixels(clip, layer)
      expect(Array.from(actual.data.subarray((11 * 32 + 15) * 4, (11 * 32 + 15) * 4 + 8))).toEqual(Array.from(pixels.data.subarray(0, 8)))
      const preview = await readClipLayerPreview(SQL, result.bytes, Number(layer.MainId))
      expect(preview.bytes.subarray(0, 8)).toEqual(new Uint8Array([137,80,78,71,13,10,26,10]))
    } finally { clip.close() }
  })
  it('updates the selected sheet timeline and preserves the other timeline mixer', async () => {
    const { original, document } = await setup()
    const result = await save(change(document, project => setEvent(project, 'A', project.logicalSheet.frameOrigin + 12, project.bindings[0].keyId, 'action')))
    const parsed = await readClip(SQL, result.bytes, 'edited.clip')
    expect(parsed.timelines[0].tracks[0].frames).toContainEqual({ frame: 12, value: '001' })
    expect(parsed.timelines[1].tracks[0].frames).toEqual([{ frame: 0, value: '001' }, { frame: 6, value: '002' }])
    const before = new ClipContainer(SQL, original.bytes), after = new ClipContainer(SQL, result.bytes)
    try {
      const timeline = before.rows('TimeLine')[1]
      const track = before.rows('Track').find(row => row.ItemId === timeline.MainId && row.TrackKind === 2000)!
      expect(after.row('Track', track.MainId)).toEqual(track)
    } finally { before.close(); after.close() }
  })
  it('renames a cel across preserved native timelines without changing sheet notation', async () => {
    const { document } = await setup()
    const binding = document.registeredCells.bindings[0]
    const changed = change(document, project => updateClipLayer(project, binding.clipLayerId!, { name: '003' }))
    const parsed = await readClip(SQL, (await save(changed)).bytes, 'renamed.clip')
    expect(parsed.timelines.every(timeline => timeline.tracks[0].frames[0].value === '003')).toBe(true)
    expect(changed.registeredCells.keys[0].displayLabel).toBe('001')
  })
  it('removes an animation subtree and its tracks while keeping the other document rows', async () => {
    const { document, folder, data } = await setup()
    const result = await save(change(document, project => deleteClipLayer(project, folder.id)))
    const parsed = await readClip(SQL, result.bytes, 'deleted.clip')
    expect(clipImportFolders(parsed.nodes)).toHaveLength(0)
    expect(parsed.timelines.every(timeline => timeline.tracks.length === 0)).toBe(true)
    for (const layer of data.layers!.filter(layer => layer.locked)) expect(parsed.layers).toContainEqual(layer)
  })
  it.each(['empty', 'absent'] as const)('opens an illustration with %s timeline tables, retains bytes, and can add animation', async mode => {
    const clip = new ClipContainer(SQL, seed)
    let bytes: Uint8Array
    try {
      clip.db.run('DELETE FROM Track'); clip.db.run('DELETE FROM TimeLine')
      clip.db.run('UPDATE AnimationCutBank SET FirstTimeLine=0')
      if (mode === 'absent') {
        clip.db.run('DROP TABLE Track'); clip.db.run('DROP TABLE TimeLine'); clip.db.run('DROP TABLE AnimationCutBank')
        clip.db.run('ALTER TABLE Layer DROP COLUMN AnimationFolder')
      }
      bytes = clip.bytes()
    } finally { clip.close() }
    const data = await readClip(SQL, bytes!, 'illustration.clip')
    expect(data.timelines).toEqual([])
    const document = openClipDocument(data, clipSourceDataUrl(bytes!), { timelineIds: [], role: 'action', columns: [] })
    expect((await save(document)).bytes).toEqual(bytes!)
    const newFolder = createClipNode('A', 'animation', null, 'new-animation')
    const cel = createClipNode('001', 'raster', newFolder.id, 'new-cel')
    const edited = change(document, project => addClipLayers(project, [newFolder, cel]))
    const plan = buildClipRegistrationPlan(edited, 'action')
    plan.timelines[0].tracks = [{ folderId: newFolder.id, frames: [{ frame: 0, value: '001' }] }]
    const result = await writeClip(SQL, seed, { plan, canvas, fit: 'crop', images: {} })
    const reopened = await readClip(SQL, result.bytes, 'animated.clip')
    const folder = reopened.layers!.find(layer => layer.name === 'A' && layer.kind === 'animation')!
    expect(folder).toBeTruthy()
    expect(reopened.timelines[0].tracks.find(track => track.layerId === folder.id)?.frames).toEqual([{ frame: 0, value: '001' }])
  })
})
