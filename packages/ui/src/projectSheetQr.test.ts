import { describe, expect, it } from 'vitest'
import { createProjectFromTrackLabels, createStackGuideLabel, digitalStandardSheetTemplate, standardA3SheetTemplate as base, withSheetTemplatePaperTracks, type CutProject } from '@xsheet-remap/core'
import { openSheetLink, openImageSheetPackets, richerSheetImage, SHEET_IMAGE_URL } from '@xsheet-remap/adapters'
import { APP_LINK_URL } from './appLinkQr'
import { withProjectSheetQr } from './projectSheetQr'
import { createSheetRenderModelContext } from './sheetRenderModel'
import { buildTemplateChromeRenderModel } from './templateEditorGeometry'

const names = Array.from('ABCDEFGHI'), template = withSheetTemplatePaperTracks(base, names)
function model(p: CutProject, sheet = template) {
  const ctx = createSheetRenderModelContext(p, sheet)
  const chrome = buildTemplateChromeRenderModel(sheet, ctx.paperTracks, ctx.displayDurationFrames, { timelineLanes: ctx.timelineLanes })
  return {
    base: chrome.branding!, memo: chrome.formFields.find(f => f.fieldId === 'memo.body')!.rect,
    chrome: (i: number) => withProjectSheetQr(chrome, ctx, p, ctx.pages[i]!),
    qr: (i: number) => withProjectSheetQr(chrome, ctx, p, ctx.pages[i]!).branding!
  }
}
function populated(from: number, to: number, randomText = false) {
  const p = createProjectFromTrackLabels(names, { template })
  p.logicalSheet.durationFrames = 288
  let state = 913852
  function next() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state >>> 22
  }
  for (const paperTrack of names) for (const sheetRole of ['action', 'cell'] as const) {
    for (let frame = from; frame <= to; frame++) {
      const id = String(p.logicalSheet.keys.length)
      const label = randomText ? Array.from({ length: 12 }, () => String.fromCharCode(0x3400 + next())).join('') : String(next() % 64)
      p.logicalSheet.keys.push({ paperTrack, sheetRole, keyId: id, displayLabel: label, createdFrom: 'manual' })
      p.logicalSheet.events.push({ paperTrack, sheetRole, frame, keyId: id, valueKind: 'cell', eventId: id })
    }
  }
  return p
}

const cueText = (length: number, offset = 0) => Array.from({ length }, (_, i) =>
  String.fromCharCode(0x3400 + (i + offset) * 7331 % 20011)).join('')

describe('QR placement and recovery on standard sheets', () => {
  it('only moves the crowded page, clears penned corners and never covers a filled memo', () => {
    const p = populated(145, 288), page = model(p)
    const small = page.qr(0), dense = page.qr(1)
    expect([small.warning, dense.warning]).toEqual([undefined, undefined])
    expect(small.qrRect.x).toBeGreaterThan(.92)
    expect(small.qrRect.y + small.qrRect.h).toBeLessThan(page.memo.y)
    expect(dense.qrRect.x).toBeGreaterThan(page.memo.x + page.memo.w / 2)
    expect(dense.qrRect.y).toBeGreaterThan(page.memo.y)
    expect(dense.qrRect.y + dense.qrRect.h).toBeLessThan(page.memo.y + page.memo.h)
    expect(openSheetLink(new URL(dense.url).hash).workspace!.project.logicalSheet.events).toHaveLength(144 * 18)
    const hit = { x: dense.qrRect.x + dense.qrRect.w / 2, y: dense.qrRect.y + dense.qrRect.h / 2 }
    p.memos = [{
      kind: 'page', target: { kind: 'page', pageId: 'page_2' }, memoId: 'p', order: 0, texts: [],
      strokes: [{ tool: 'pen', pageId: 'page_2', annotationId: 'p1', color: '#000', width: .001, points: [{ ...hit }] }]
    }]
    expect(model({ ...p }).qr(1).qrRect.x).toBeLessThan(dense.qrRect.x)
    if (p.memos[0]?.kind !== 'page') throw new Error('expected a page memo')
    p.memos[0].strokes[0]!.width = 2
    const unavailable = model({ ...p }).qr(1)
    expect(unavailable).toMatchObject({ url: APP_LINK_URL, qrRect: page.base.qrRect, qrPath: page.base.qrPath })
    expect(unavailable.warning).toContain('空きがありません')
  })

  it('reassembles two dense A–I ACTION/CEL pages in reverse order and retains every label', () => {
    const p = populated(1, 288), page = model(p), qr = [page.qr(0), page.qr(1)]
    const data = new Map<string, string>(), storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v) } }
    expect(openSheetLink(new URL(qr[1]!.url).hash, storage).message).toContain('全2ページ中1ページ')
    const copy = openSheetLink(new URL(qr[0]!.url).hash, storage).workspace!.project
    const values = (project: CutProject) => {
      const keys = new Map(project.logicalSheet.keys.map(k => [k.keyId, k.displayLabel]))
      return project.logicalSheet.events.map(e => [e.frame, e.sheetRole, e.paperTrack, keys.get(e.keyId)].join('/')).sort()
    }
    expect(values(copy)).toEqual(values(p))
  })

  it('leaves a capacity notice when even the mandatory page exceeds a QR', () => {
    const page = model(populated(1, 144, true)), qr = page.qr(0)
    expect(qr).toMatchObject({ url: APP_LINK_URL, qrRect: page.base.qrRect, qrPath: page.base.qrPath })
    expect(qr.warning).toContain('容量を超えています')
    expect(qr.warning).toContain('ACTION、CEL')
    expect(qr.warning).not.toMatch(/SOUND|CAMERA|セリフ|MEMO/)
  })

  it('joins a large L scan from the second page with an M scan from the first', () => {
    const p = createProjectFromTrackLabels(names, { template })
    p.logicalSheet.durationFrames = 288
    p.timedRangeCues = [cueText(400), cueText(1050, 400)].map((text, i) => ({
      cueId: String(i), role: 'sound', label: '声' + i, laneId: 'voice', text, frameStart: 2 + i * 144, frameEnd: 9 + i * 144,
    }))
    const page = model(p), first = page.qr(0), second = page.qr(1)
    const large = new URL(second.url).hash
    expect(large.slice(3).length).toBeGreaterThan(5481) // Beyond version 40-M with this URL prefix.
    expect([first.warning, second.warning]).toEqual([undefined, undefined])
    expect(second.qrRect.y).toBeGreaterThan(page.memo.y)
    const cache = new Map<string, string>()
    const storage = { getItem: (k: string) => cache.get(k) ?? null, setItem: (k: string, v: string) => cache.set(k, v) }
    expect(openSheetLink(large, storage).message).toContain('全2ページ中1ページ')
    const joined = openSheetLink(new URL(first.url).hash, storage)
    expect(joined.message).toBe('全2ページを復元しました。')
    for (const cue of p.timedRangeCues) {
      expect(joined.workspace!.project.timedRangeCues.find(c => c.frameStart === cue.frameStart))
        .toMatchObject({ label: cue.label, frameEnd: cue.frameEnd, text: cue.text })
    }
  })

  it('keeps dialogue in a shallow digital MEMO and uses M again when its corners are occupied', () => {
    const sheet = withSheetTemplatePaperTracks(digitalStandardSheetTemplate, names)
    const p = createProjectFromTrackLabels(names, { template: sheet })
    p.logicalSheet.durationFrames = 144
    const text = cueText(820)
    p.timedRangeCues = [{ cueId: 's', role: 'sound', label: 'ミカ', laneId: 'voice', text, frameStart: 2, frameEnd: 8 }]
    const page = model(p, sheet), full = page.qr(0)
    expect(new URL(full.url).hash.slice(3).length).toBeLessThan(5481)
    expect(full.qrRect.y).toBeGreaterThan(page.memo.y)
    expect(full.warning).toBeUndefined()
    expect(openSheetLink(new URL(full.url).hash).workspace!.project.timedRangeCues[0]!.text).toBe(text)
    p.memos = [{ kind: 'page', target: { kind: 'page', pageId: 'page_1' }, memoId: 'p', order: 0, texts: [],
      strokes: [{ tool: 'pen', pageId: 'page_1', annotationId: 'p1', color: '#000', width: 2, points: [{ x: .5, y: page.memo.y }] }] }]
    const compact = model({ ...p }, sheet).qr(0)
    expect(compact.qrRect.y + compact.qrRect.h).toBeLessThan(page.memo.y)
    expect(compact.warning).toContain('セリフ本文（1件）')
    expect(openSheetLink(new URL(compact.url).hash).workspace!.project.timedRangeCues).toMatchObject([
      { label: 'ミカ', frameStart: 2, frameEnd: 8, text: '' },
    ])
  })

  it('uses the full ordinary QR first, then the expanded field before dropping instructions', () => {
    const p = createProjectFromTrackLabels(names, { template })
    const text = cueText(1050)
    const cue = { cueId: 's', role: 'sound' as const, laneId: 's', frameStart: 1, frameEnd: 5, label: '声', text: '明日ね' }
    p.timedRangeCues = [cue]
    p.cut.custom = { '補足': text }
    const supplemental = model(p).qr(0)
    expect(supplemental.warning).toBeUndefined()
    expect(openSheetLink(new URL(supplemental.url).hash).workspace!.project.timedRangeCues[0]!.text).toBe(cue.text)
    const large = { ...p, timedRangeCues: [{ ...cue, text: cueText(1050, 1100) }] }
    const low = model(large).qr(0)
    expect(low.url).toBe(SHEET_IMAGE_URL)
    expect(low.warning).toBeUndefined()
    const ctx = createSheetRenderModelContext(large, template)
    const payload = richerSheetImage(large, template, ctx.pages[0]!, ctx.pages.length, '')!
    const restored = openImageSheetPackets([payload.packed]).workspace!.project
    expect(restored.timedRangeCues[0]!.text).toBe(large.timedRangeCues[0]!.text)
    expect(restored.cut.custom).toEqual(large.cut.custom)
    const cameraOnly = { ...p, cut: { ...p.cut, custom: {} }, timedRangeCues: [{ ...cue, role: 'camera' as const, text }] }
    expect(model(cameraOnly).qr(0)).toMatchObject({ url: SHEET_IMAGE_URL, warning: undefined })
  })

  it.each([base, digitalStandardSheetTemplate])('returns the reserved area to its original use after shortening the sheet on $name', preset => {
    const p = createProjectFromTrackLabels(names, { template: preset })
    const initial = model(p, preset).chrome(0)
    const cue = { cueId: 's', role: 'sound' as const, label: 'ミカ', laneId: 'voice', text: cueText(1800), frameStart: 2, frameEnd: 8 }
    const full = model({ ...p, timedRangeCues: [cue] }, preset).chrome(0)
    expect(full.branding!.url).toBe(SHEET_IMAGE_URL)
    const memo = (chrome: typeof initial) => chrome.formFields.find(f => f.fieldId === 'memo.body')!.rect
    if (preset === base) {
      expect(initial.formFields.some(f => f.regionId === 'top_count_table_area')).toBe(true)
      expect(full.formFields.some(f => f.regionId === 'top_count_table_area')).toBe(false)
      expect(full.formLabels.some(l => l.key.startsWith('top_count_table_area:'))).toBe(false)
      expect(memo(full)).toEqual(memo(initial))
    } else {
      expect(memo(full).x).toBe(memo(initial).x)
      expect(memo(full).x + memo(full).w).toBeLessThan(full.branding!.qrRect.x)
      expect(memo(initial).x + memo(initial).w).toBeCloseTo(full.branding!.qrRect.x + full.branding!.qrRect.w)
    }
    const small = model({ ...p, timedRangeCues: [{ ...cue, text: 'おはよう' }] }, preset).chrome(0)
    expect(new URL(small.branding!.url).hash).toMatch(/^#s=/)
    expect(small.formFields).toEqual(initial.formFields)
  })

  it('retains mandatory text and camera/sound ahead of optional MEMO text when space runs out', () => {
    const { project: p } = createStackGuideLabel(createProjectFromTrackLabels(names, { template }), { label: 'BOOK', gapIndex: 2, displayRole: 'cell' })
    p.timedRangeCues = [
      { cueId: 'line', role: 'sound', laneId: 'line', frameStart: 1, frameEnd: 18, label: '声', text: 'おはよう' },
      { cueId: 'silent', role: 'sound', laneId: 'line', frameStart: 20, frameEnd: 30, label: '息', text: '' },
      { cueId: 'cam', role: 'camera', laneId: 'cam', frameStart: 2, frameEnd: 12, label: '寄り', text: 'ゆっくり',
        camera: { shape: 'range', startLabel: '引き', endLabel: '止め' } },
    ]
    const text = cueText(7000)
    p.cut.custom = { '補足': text }
    p.sheetFormData.pages.page_1 = { 'memo.body': { kind: 'text', value: '登場時の声' } }
    const qr = model(p).qr(0), opened = openSheetLink(new URL(qr.url).hash)
    expect(qr.warning).toContain('MEMO（1件）')
    expect(qr.warning).not.toMatch(/SOUND|CAMERA|セリフ/)
    expect(opened.workspace!.project.timedRangeCues[0]?.text).toBe('おはよう')
    expect(opened.workspace!.project.stackGuideLabels).toMatchObject([{ label: 'BOOK', insertAfterPaperTrack: 'B' }])
    expect(opened.message).toContain('補足文字')
    const longDialogue = { ...p, timedRangeCues: p.timedRangeCues.map(cue => cue.cueId === 'line' ? { ...cue, text } : cue) }
    const compact = model(longDialogue).qr(0), minimum = openSheetLink(new URL(compact.url).hash)
    expect(compact.warning).toContain('セリフ本文（1件）')
    expect(compact.warning).not.toMatch(/SOUND|CAMERA/)
    expect(minimum.message).toContain('セリフ本文')
    expect(minimum.workspace!.project.timedRangeCues).toMatchObject([
      { role: 'sound', label: '声', text: '', frameStart: 1, frameEnd: 18 },
      { role: 'sound', label: '息', text: '', frameStart: 20, frameEnd: 30 },
      { role: 'camera', label: '寄り', text: 'ゆっくり', camera: { shape: 'range', points: [{ label: '引き' }, { label: '止め' }] } },
    ])
    expect(minimum.workspace!.project.stackGuideLabels).toMatchObject([{ label: 'BOOK', displayRole: 'cell', insertAfterPaperTrack: 'B' }])
    for (const role of ['camera', 'sound'] as const) {
      const hugeLane = { ...p, timedRangeCues: p.timedRangeCues.map(cue => cue.role === role ? { ...cue, label: text } : cue) }
      const result = model(hugeLane).qr(0)
      const restored = openSheetLink(new URL(result.url).hash).workspace!.project.timedRangeCues
      expect(restored.map(c => c.text)).toEqual(role === 'camera' ? ['おはよう', ''] : ['ゆっくり'])
      expect(result.warning).toContain(role === 'camera' ? 'CAMERA指示（1件）' : 'SOUNDのラベル・区間（2件）')
    }
  })
})
