import { describe, expect, it } from 'vitest'
import {
  activeCutProjectFromDocument, createProjectDocumentFromCutProject, createProjectFromTemplate, createSheetPages,
  createStackGuideLabel, digitalStandardSheetTemplate, standardA3SheetTemplate, type StackGuideLabel,
} from '@xsheet-remap/core'
import { decodeProjectFileBytes, encodeProjectArchive } from '../projectArchive'
import { collectLinkSheet, selectLinkPage } from './model'
import { encodeSheetLink } from './packet'
import { openSheetLink } from './restore'
import { sheetQrCandidates } from './index'
import { limitLinkPage, omittedPart } from './retention'

describe('printed BG/BOOK instructions', () => {
  it.each([standardA3SheetTemplate, digitalStandardSheetTemplate])('restores labels, anchors and stacking order on $name', async template => {
    let project = createProjectFromTemplate(template)
    const add = (label: string, gapIndex: number, options: Partial<StackGuideLabel>) => {
      project = createStackGuideLabel(project, { ...options, label, gapIndex }).project
    }
    add('BG', 0, { kind: 'background', displayRole: 'action', viewSnapIndex: 0 })
    add('BOOK・手前', 2, { kind: 'book', displayRole: 'cell', viewSnapIndex: 5 })
    add('BOOK・手前', 2, { kind: 'reference', displayRole: 'cell', viewSnapIndex: 5, exportAsStaticCell: false })
    add('撮影注記', 9, { kind: 'camera-note', viewTemplateId: 'earlier-template', viewSnapIndex: 7 })
    const source = project.stackGuideLabels
    const sheet = collectLinkSheet(project, template)
    const page = createSheetPages(template, project.logicalSheet.durationFrames)[0]!
    const full = selectLinkPage(sheet, page, 1, true)
    const qr = encodeSheetLink(full)!
    const copy = openSheetLink('#s=' + qr).workspace!.project
    // The editable XSR obtained from a scan keeps both identically named guides.
    const saved = await encodeProjectArchive(createProjectDocumentFromCutProject(copy, { sheetTemplate: template }))
    const reopened = activeCutProjectFromDocument((await decodeProjectFileBytes(saved)).document)
    for (const restored of [copy, reopened]) {
      expect(restored.stackGuideLabels).toHaveLength(4)
      expect(new Set(restored.stackGuideLabels.map(g => g.labelId)).size).toBe(4)
      for (const g of source) {
        const actual = restored.stackGuideLabels.find(candidate => candidate.kind === g.kind)!
        expect(actual).toMatchObject({ label: g.label, displayRole: g.displayRole, kind: g.kind, gapIndex: g.gapIndex,
          insertAfterPaperTrack: g.insertAfterPaperTrack, orderInGap: g.orderInGap, placement: g.placement,
          stackBand: g.stackBand, viewTemplateId: g.viewTemplateId, viewSnapIndex: g.viewSnapIndex,
          exportAsStaticCell: g.exportAsStaticCell, assetIds: [] })
      }
    }
    const renamed = { ...project, stackGuideLabels: source.map(g => ({ ...g, label: g.label + '改' })) }
    expect(collectLinkSheet(renamed, template).group).not.toEqual(sheet.group)
    const attached = { ...project, stackGuideLabels: source.map(g => ({ ...g, clipLayerId: 'layer-id', assetIds: ['art-id'] })) }
    expect(encodeSheetLink(selectLinkPage(collectLinkSheet(attached, template), page, 1, true))).toBe(qr)
  })

  it('keeps guides on every partial page at minimum capacity and joins repeated scans once', () => {
    const template = standardA3SheetTemplate
    const { project, label } = createStackGuideLabel(createProjectFromTemplate(template), { label: 'BOOK', gapIndex: 2 })
    project.logicalSheet.durationFrames = 288
    const pages = createSheetPages(template, 288), cache = new Map<string, string>()
    const storage = { getItem: (k: string) => cache.get(k) ?? null, setItem: (k: string, v: string) => cache.set(k, v) }
    const scan = (i: number) => {
      const packet = limitLinkPage(selectLinkPage(collectLinkSheet(project, template), pages[i]!, 2, false),
        omittedPart.sound | omittedPart.camera | omittedPart.fields)
      return openSheetLink('#s=' + encodeSheetLink(packet), storage)
    }
    for (const i of [1, 1, 0]) {
      const opened = scan(i)
      expect(opened.message).toContain(i ? '全2ページ中1ページ' : '全2ページを復元')
      expect(opened.workspace!.project.stackGuideLabels).toMatchObject([{ label: 'BOOK', insertAfterPaperTrack: 'B' }])
    }
    project.stackGuideLabels = [{ ...label, displayRole: 'cell', gapIndex: 1, insertAfterPaperTrack: 'A', orderInGap: 0.5 }]
    const changed = scan(0)
    expect(changed.message).toContain('全2ページ中1ページ')
    expect(changed.workspace!.project.stackGuideLabels).toMatchObject([{ insertAfterPaperTrack: 'A', displayRole: 'cell', orderInGap: 0.5 }])
    // Even the lowest tier cannot silently discard an unrepresentable guide.
    const oversized = { ...project, stackGuideLabels: [{ ...label, label: '字'.repeat(100_000) }] }
    expect([...sheetQrCandidates(oversized, template, pages[0]!, 2)]).toEqual([])
  })

  it('still opens the printed 0.1.874 sample', () => {
    const hash = '#s=049753574093260483167100610304723394643518728120697782886614855280489943416725187985408003095416784353133947499484670000000029429'
    const copy = openSheetLink(hash).workspace!.project
    expect(copy.cut).toMatchObject({ title: '星', episode: '7', scene: '4', cut: '021' })
    expect(copy.logicalSheet.keys.map(k => k.displayLabel)).toEqual(['7', 'B3'])
    expect(copy.stackGuideLabels).toEqual([])
  })
})
