import { describe, expect, it } from 'vitest'
import {
  createProjectFromTemplate, createSheetPages, digitalStandardSheetTemplate, logicalSheetDisplayFrameStart,
  projectSheetLayoutOptions, resolveSheetTemplateGridLayout, standardA3SheetTemplate, updateLogicalSheetSettings,
  type SheetTemplate,
} from '@xsheet-remap/core'
import { buildTemplateGridOverlayRenderModel } from './templateEditorGeometry'
import { gridRowLineAt } from './sheetTimeRuling'

function renderedGrid(template: SheetTemplate, regionId: string, pre: number, post = 0, fps = 24, pageIndex = 0, paperImageVisible = false) {
  const project = updateLogicalSheetSettings(createProjectFromTemplate(template), {
    frameOrigin: 101, durationFrames: 240, fps,
    workRange: { preRollFrames: pre, showPreRoll: pre > 0, postRollFrames: post, showPostRoll: post > 0 },
  })
  const base = projectSheetLayoutOptions(project, template)
  const page = createSheetPages(template, base.durationFrames!, logicalSheetDisplayFrameStart(project.logicalSheet))[pageIndex]!
  const region = template.regions.find(region => region.regionId === regionId)!
  const options = { ...base, durationFrames: page.frameEnd - page.frameStart + 1, pageFrameStart: page.frameStart,
    cutFrameOrigin: project.logicalSheet.frameOrigin, fps: project.logicalSheet.fps, paperImageVisible }
  const layout = resolveSheetTemplateGridLayout(template, region, options)!
  const model = buildTemplateGridOverlayRenderModel(template, region, options)!
  const row = (y: number) => Math.round((y - layout.rect.y) / layout.frames.rowHeight)
  const lines = (weight: string, ticks = false) => model.rowPaths
    .filter(path => path.className.includes(weight) && path.className.includes('gridTimeTick') === ticks)
    .flatMap(path => path.segments.map(segment => row(segment.y1)))
  const counter = (seconds: string) => row(model.secondCounters.find(item => item.text === seconds)!.y + 3 / model.pageSize.heightPx)
  return { layout, model, row, lines, counter }
}

describe('cut-relative time ruling', () => {
  for (const [template, regionId] of [[digitalStandardSheetTemplate, 'digital_cell_grid'], [standardA3SheetTemplate, 'left_cell_grid']] as const) {
    it.each([
      [0, 0, 24, 12, 24],
      [0, 24, 24, 12, 24],
      [24, 0, 24, 36, 48],
      [25, 24, 24, 37, 49],
      [25, 0, 30, 40, 55],
    ])(`${template.name}: pre %i, post %i, %i fps puts half/full seconds at rows %i/%i`, (pre, post, fps, half, full) => {
      const grid = renderedGrid(structuredClone(template), regionId, pre, post, fps)
      expect(grid.lines('gridLineMedium')).toContain(half)
      expect(grid.lines('gridLineStrong')).toContain(full)
      expect(grid.lines('gridLineStrong')).not.toContain(full - 1)
      expect(grid.counter('1')).toBe(full)
      expect(grid.model.backgroundBands.map(band => grid.row(band.rect.y))).toContain(full)
      expect(grid.model.rowPaths.some(path => path.className.includes('gridTimeTick'))).toBe(false)
    })
  }

  it.each([['right_cell_grid', 0, '2'], ['left_cell_grid', 1, '5']] as const)('carries time into %s on page %i', (regionId, page, second) => {
    const grid = renderedGrid(standardA3SheetTemplate, regionId, 25, 0, 24, page)
    expect(grid.lines('gridLineStrong')[0]).toBe(1)
    expect(grid.counter(second)).toBe(1)
  })

  it('leaves image ruling on the printed rows and puts short and long time ticks next to CEL', () => {
    const grid = renderedGrid(standardA3SheetTemplate, 'left_cell_grid', 25, 0, 24, 0, true)
    expect(grid.lines('gridLineStrong')).toEqual([0, 24, 48, 72])
    expect(grid.lines('gridLineMedium', true)).toContain(37)
    expect(grid.lines('gridLineStrong', true)).toContain(49)
    expect(grid.counter('1')).toBe(49)
    for (const path of grid.model.rowPaths.filter(path => path.className.includes('gridTimeTick'))) {
      const { x1, x2 } = path.segments[0]!
      expect(Math.max(x1, x2)).toBeLessThan(grid.layout.rect.x)
      expect(Math.abs(x2 - x1) * grid.model.pageSize.widthPx).toBeCloseTo(path.className.includes('Strong') ? 14 : 7)
    }
    const sound = renderedGrid(standardA3SheetTemplate, 'left_sound_grid', 25, 0, 24, 0, true)
    expect(sound.model.rowPaths.every(path => path.style?.pattern === 'dotted')).toBe(true)
  })

  it('keeps custom frame intervals and offsets and rounds fractional-second boundaries without accumulating drift', () => {
    const custom = gridRowLineAt({ rowLineRules: [{ every: 8, offset: 2, weight: 'medium' }] }, -25, 30)
    expect(custom(35)).toContain('gridLineMedium')
    expect(custom(34)).toBe('gridLine')
    const grid = digitalStandardSheetTemplate.regions.find(region => region.grid?.role === 'cell')!.grid!
    const odd = gridRowLineAt(grid, 0, 25)
    expect(odd(13)).toContain('gridLineMedium')
    expect(odd(25)).toContain('gridLineStrong')
    expect(odd(38)).toContain('gridLineMedium')
    const fractional = gridRowLineAt(grid, 0, 24000 / 1001)
    expect(fractional(2997)).toContain('gridLineStrong')
    expect(fractional(-2997)).toContain('gridLineStrong')
    expect(fractional(3000)).toBe('gridLine')
  })
})
