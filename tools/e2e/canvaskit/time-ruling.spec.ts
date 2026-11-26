import { readFileSync } from 'node:fs'
import { expect, test, type Page } from './fixtures'
import { activateControl } from './input'
import { waitForPaperPaint } from '../paper-paint-contract'
import { channel, psdRaster, readPng, type Raster } from '../raster'
import { readPsdComposite } from '../psd-composite'
import {
  addOverlayPaperTrack, createProjectDocumentFromCutProject, createProjectFromTemplate, digitalStandardSheetTemplate,
  projectSheetLayoutOptions, resolveSheetTemplateGridLayout, standardA3SheetTemplate, updateLogicalSheetSettings,
} from '../../../packages/core/src/index'
import { encodeProjectArchive } from '../../../packages/adapters/src/projectArchive'

const paint = (page: Page) => waitForPaperPaint({ evaluate: <T>(expression: string) => page.evaluate<T>(expression) })

function hasLineInk(image: Raster, x: number, y: number, ink: 'red' | 'blue') {
  for (let py = Math.round(y) - 2; py <= Math.round(y) + 2; py++) {
    for (let px = Math.round(x) - 1; px <= Math.round(x) + 1; px++) {
      const red = channel(image, px, py, 0), blue = channel(image, px, py, 2)
      if ((ink === 'red' ? red - blue : blue - red) > 30) return true
    }
  }
  return false
}

for (const paper of [false, true]) {
  test(`cut-relative ruling reaches screen and image exports with 25 pre-roll frames (${paper ? 'paper underlay' : 'digital'})`, async ({ page }, info) => {
    const template = structuredClone(paper ? standardA3SheetTemplate : digitalStandardSheetTemplate)
    template.templateId = paper ? 'paper-time-ruling-test' : 'digital-time-ruling-test'
    if (paper) template.defaultUnderlayUsage = 'canvas'
    template.theme.ink.lines.strong = '#e51a22'
    template.theme.ink.lines.medium = '#194ee4'
    let project = updateLogicalSheetSettings(createProjectFromTemplate(template), {
      durationFrames: 48, workRange: { preRollFrames: 25, showPreRoll: true, postRollFrames: 0, showPostRoll: false },
    })
    if (paper) project = addOverlayPaperTrack(project, { paperTrack: 'J', sheetRole: 'cell', snapIndex: 0 }).project
    const archive = await encodeProjectArchive(createProjectDocumentFromCutProject(project, { sheetTemplate: template }))
    await page.goto('./')
    await activateControl(page, page.getByLabel('画面切替', { exact: true }))
    await page.getByRole('button', { name: 'プロジェクトを開く…', exact: true }).setInputFiles({
      name: 'time-ruling.xsr', mimeType: 'application/octet-stream', buffer: Buffer.from(archive),
    })
    const figure = page.locator('figure.sheetPage').first(), svg = figure.locator('.sheetSvg')
    await expect(figure).toHaveAttribute('aria-label', /-24-48F/)
    await expect(svg).toHaveAttribute('data-canvaskit-state', 'active')
    const region = template.regions.find(item => item.grid?.role === 'cell')!
    const grid = resolveSheetTemplateGridLayout(template, region, projectSheetLayoutOptions(project, template))!
    const cellX = grid.columns[0]!.x + grid.columns[0]!.w / 2
    const tickX = grid.rect.x - 6 / grid.pageSize.widthPx
    const rowY = (row: number) => grid.rect.y + row * grid.frames.rowHeight
    await svg.evaluate((element, point) => {
      const view = element.closest('.sheetViewport')!, target = element.getBoundingClientRect(), clip = view.getBoundingClientRect()
      view.scrollBy(target.left + target.width * point.x - clip.left - clip.width / 2,
        target.top + target.height * point.y - clip.top - clip.height / 2)
    }, { x: cellX, y: rowY(48) })
    await paint(page)
    const bounds = (await svg.boundingBox())!
    const screen = await readPng(await page.screenshot({ path: info.outputPath('ruling.png'), scale: 'css' }))
    const onScreen = (x: number, row: number) => hasLineInk(screen, bounds.x + x * bounds.width, bounds.y + rowY(row) * bounds.height, 'red')
    expect(onScreen(cellX, 48), 'old printed position').toBe(paper)
    expect(onScreen(cellX, 49), 'cut-relative full-width line').toBe(!paper)
    if (paper) {
      expect(onScreen(tickX, 49), 'cut-relative margin tick').toBe(true)
      const overlay = svg.locator('.overlayPaperTrack').first().locator('.overlayPaperTrackLine')
      await expect(overlay.nth(48)).toHaveClass(/gridLineStrong/)
      await activateControl(page, page.getByLabel('表示設定', { exact: true }))
      await page.getByRole('checkbox', { name: '紙シート画像', exact: true }).uncheck()
      await expect(svg.locator('.sheetImage')).toHaveCount(0)
      await expect(overlay.nth(49)).toHaveClass(/gridLineStrong/)
      await expect(overlay.nth(48)).not.toHaveClass(/gridLineStrong/)
      await page.keyboard.press('Escape')
    }

    const format = paper ? 'PNG' : 'PSD'
    for (const includeImage of paper ? [true, false] : [false]) {
      await activateControl(page, page.getByLabel('画面切替', { exact: true }))
      await activateControl(page, page.getByRole('button', { name: '書き出し ›', exact: true }))
      await activateControl(page, page.getByRole('button', { name: `タイムシート画像を${format}形式で書き出す`, exact: true }))
      const dialog = page.getByRole('dialog', { name: '画像書き出し', exact: true })
      if (paper) await dialog.getByRole('checkbox', { name: 'テンプレ画像', exact: true }).setChecked(includeImage)
      const download = page.waitForEvent('download')
      await activateControl(page, dialog.getByRole('button', { name: '保存', exact: true }))
      const file = info.outputPath(`ruling-${includeImage}.${format.toLowerCase()}`)
      await (await download).saveAs(file)
      const bytes = readFileSync(file)
      const image = paper ? await readPng(bytes) : psdRaster(readPsdComposite(bytes))
      const inkAt = (x: number, row: number, ink: 'red' | 'blue') => hasLineInk(image, x * image.width, rowY(row) * image.height, ink)
      expect(inkAt(cellX, 48, 'red')).toBe(includeImage)
      expect(inkAt(cellX, 49, 'red')).toBe(!includeImage)
      expect(inkAt(cellX, 37, 'blue')).toBe(!includeImage)
      expect(inkAt(tickX, 49, 'red')).toBe(includeImage)
      expect(inkAt(tickX, 37, 'blue')).toBe(includeImage)
    }
  })
}
