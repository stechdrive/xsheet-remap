import { it, expect } from 'vitest'
import {
  cameraCueCandidates,
  createDefaultProject,
  ensureClipDocument,
  transferCameraCues,
  createClipNode,
  createProjectDocumentFromCutProject,
  parseProjectDocument,
  activeCutProjectFromDocument,
} from './index'

it('imports factual camera keys, preserves fractional source time, reloads and updates the same cue', () => {
  const base = ensureClipDocument(createDefaultProject()),
    doc = base.clipDocument!
  const layer = { ...createClipNode('撮影', 'folder', null, 'cam'), animationControl: 'camera' as const }
  const time = {
    id: 't',
    name: 'cut',
    fps: 24,
    startFrame: 0,
    endFrame: 24,
    tracks: [],
    motionTracks: [
      {
        id: 1,
        uuid: 'ct',
        kind: 2005,
        layerId: 'cam',
        clips: [
          {
            start: 0,
            end: 24,
            curves: [
              {
                property: 'ImageScale',
                unit: 'percent',
                keys: [
                  { frame: 2.5, value: 100, interpolation: 'Linear' },
                  { frame: 10, value: 80, interpolation: 'Constant' },
                ],
              },
            ],
          },
        ],
      },
    ],
  }
  const project = {
    ...base,
    clipDocument: { ...doc, nodes: [...doc.nodes, layer], sourceTimelines: [time], timelineIds: { cut_1: 't' } },
  }
  const [candidate] = cameraCueCandidates(project, 'cut_1')
  expect(candidate).toMatchObject({ isCamera: true, label: '撮影 枠倍率 100→80%' })
  const one = transferCameraCues(project, 'cut_1', new Map([[candidate.id, 'TU']]))
  const reopened = activeCutProjectFromDocument(parseProjectDocument(createProjectDocumentFromCutProject(one)))
  const two = transferCameraCues(reopened, 'cut_1', new Map([[candidate.id, '']]))
  expect(two.timedRangeCues).toHaveLength(1)
  expect(two.timedRangeCues[0]).toMatchObject({
    label: 'TU',
    frameStart: 3,
    frameEnd: 11,
    cueId: one.timedRangeCues[0].cueId,
  })
  expect(cameraCueCandidates(two, 'cut_1')[0].keys[0].frame).toBe(2.5)
})
