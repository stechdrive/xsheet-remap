import { readFileSync } from 'node:fs'
import type { Locator } from '@playwright/test'
import { expect, test, type Page } from './fixtures'
import { activateControl } from './input'
import {
  activeCutProjectFromDocument, cameraInstructionIntervals, createProjectDocumentFromCutProject,
  createProjectFromTemplate, createTimedRangeCue, standardA3SheetTemplate,
} from '../../../packages/core/src/index'
import { decodeProjectFileBytes, encodeProjectArchive } from '../../../packages/adapters/src/projectArchive'
import { waitForPaperPaint } from '../paper-paint-contract'

async function open(page: Page, bytes: Uint8Array) {
  await page.goto('./')
  await activateControl(page, page.getByLabel('画面切替', { exact: true }))
  await page.getByRole('button', { name: 'プロジェクトを開く…', exact: true }).setInputFiles({
    name: 'camera-intervals.xsr', mimeType: 'application/octet-stream', buffer: Buffer.from(bytes),
  })
  await expect(page.locator('.sheetSvg').first()).toHaveAttribute('data-canvaskit-state', 'active', { timeout: 40_000 })
  await waitForPaperPaint({ evaluate: <T>(expression: string) => page.evaluate<T>(expression) })
}

async function edit(page: Page) {
  await activateControl(page, page.locator('.cameraCueLabelHit').first())
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: '撮影指示' })
  await expect(dialog).toBeVisible()
  return dialog
}

test('CAMERA intervals preserve mixed drawings, one-frame tails, mouse boundary edits, Undo and saved Unicode', async ({ page }, info) => {
  const created = createTimedRangeCue(createProjectFromTemplate(standardA3SheetTemplate), {
    role: 'camera', laneId: 'camera_lane_1', frameStart: 1, frameEnd: 73, label: '「コーヒー。」', camera: { shape: 'overlap' },
  })
  await open(page, await encodeProjectArchive(createProjectDocumentFromCutProject(created.project, { sheetTemplate: standardA3SheetTemplate })))
  let dialog = await edit(page)
  await activateControl(page, dialog.getByRole('button', { name: '区間1の分割・尺変更', exact: true }))
  await expect(dialog.getByLabel('区間操作の値', { exact: true })).toBeInViewport()
  await dialog.getByLabel('区間操作の値', { exact: true }).fill('12')
  await expect(dialog.getByLabel('区間操作のプレビュー')).toHaveText('12・12・12・12・12・12・1 コマ （7区間・計73コマ）')
  await activateControl(page, dialog.getByRole('button', { name: '適用', exact: true }))
  await expect(dialog.locator('.cameraIntervalRow')).toHaveCount(7)
  await activateControl(page, dialog.getByRole('radio', { name: '区間1をフェードイン・ワイプイン', exact: true }))
  await dialog.getByLabel('CAMERA区間2の尺', { exact: true }).fill('8')
  await dialog.getByLabel('CAMERA境界ラベル2', { exact: true }).fill('中間')
  await expect(dialog.getByLabel('CAMERA区間2の尺', { exact: true })).toHaveValue('0+8')
  await expect(dialog.getByLabel('CAMERA区間3の尺', { exact: true })).toHaveValue('0+16')
  await expect(dialog.getByLabel('CAMERA区間7の尺', { exact: true })).toHaveValue('0+1')
  await dialog.getByLabel('全体の長さ 秒', { exact: true }).fill('0')
  await expect(dialog.getByLabel('全体の長さ 秒', { exact: true })).toHaveValue('03')
  const layout = await dialog.evaluate(element => {
    const body = element.querySelector('.cameraCueDialogBody')!
    const lefts = [...element.querySelectorAll('.cameraIntervalRow .cameraSegmentKindOptions')].map(item => Math.round(item.getBoundingClientRect().left))
    return { fitsWidth: body.scrollWidth <= body.clientWidth + 1, aligned: new Set(lefts).size === 1 }
  })
  expect(layout).toEqual({ fitsWidth: true, aligned: true })
  await page.screenshot({ path: info.outputPath('camera-interval-dialog.png') })
  await activateControl(page, dialog.getByRole('button', { name: '区間2の分割・尺変更', exact: true }))
  await expect(dialog.getByLabel('区間操作の値', { exact: true })).toBeInViewport()
  await activateControl(page, dialog.getByRole('button', { name: '更新', exact: true }))
  await expect(page.locator('.cameraCuePoint.intermediate').first()).toHaveAttribute('data-camera-point-frame', '13')
  await activateControl(page, page.getByRole('button', { name: '元に戻す', exact: true }))
  await expect(page.locator('.cameraCuePoint.intermediate')).toHaveCount(0)
  await activateControl(page, page.getByRole('button', { name: 'やり直し', exact: true }))
  await expect(page.locator('.cameraCuePoint.intermediate')).toHaveCount(6)

  // Browser mouse input in all projects; touch projects remain browser emulation.
  const hit = page.locator('.cameraCuePoint.intermediate .cameraCuePointHit').first()
  await hit.scrollIntoViewIfNeeded()
  const box = (await hit.boundingBox())!
  const svg = (await page.locator('.sheetSvg').first().boundingBox())!
  const region = standardA3SheetTemplate.regions.find(item => item.regionId === 'left_camera_grid')!
  const end = { x: svg.x + (region.rect.x + region.rect.w / region.grid!.columns.length / 2) * svg.width,
    y: svg.y + (region.rect.y + region.rect.h * (14.5 / region.grid!.rowCount)) * svg.height }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 5 })
  await page.mouse.up()
  await expect(page.locator('.cameraCuePoint.intermediate').first()).toHaveAttribute('data-camera-point-frame', '15')
  await activateControl(page, page.getByRole('button', { name: '元に戻す', exact: true }))
  await expect(page.locator('.cameraCuePoint.intermediate').first()).toHaveAttribute('data-camera-point-frame', '13')
  await activateControl(page, page.getByRole('button', { name: 'やり直し', exact: true }))
  await expect(page.locator('.cameraCuePoint.intermediate').first()).toHaveAttribute('data-camera-point-frame', '15')

  await activateControl(page, page.getByLabel('画面切替', { exact: true }))
  await activateControl(page, page.getByRole('button', { name: 'プロジェクト ›', exact: true }))
  const pending = page.waitForEvent('download')
  await activateControl(page, page.getByRole('button', { name: '名前を付けて保存…', exact: true }))
  const saved = info.outputPath('camera-intervals.xsr')
  await (await pending).saveAs(saved)
  const bytes = new Uint8Array(readFileSync(saved))
  const restored = activeCutProjectFromDocument((await decodeProjectFileBytes(bytes)).document)
  expect(restored.timedRangeCues).toHaveLength(1)
  const cue = restored.timedRangeCues[0]!
  expect(cue.cueId).toBe(created.cue.cueId)
  expect(cue.label).toBe('「コーヒー。」')
  expect(cameraInstructionIntervals({ ...cue, camera: cue.camera! }).map(item => item.durationFrames)).toEqual([14, 6, 16, 12, 12, 12, 1])
  expect(cue.camera!.segments!.map(item => item.kind)).toEqual(['fade-in', ...Array(6).fill('overlap')])
  await open(page, bytes)
  dialog = await edit(page)
  await expect(dialog.getByLabel('CAMERA区間1の尺', { exact: true })).toHaveValue('0+14')
  await expect(dialog.getByLabel('CAMERA区間7の尺', { exact: true })).toHaveValue('0+1')
  await activateControl(page, dialog.getByRole('button', { name: 'キャンセル', exact: true }))
})

test('CAMERA scrolls many divided intervals in a short window and saves the last interval', async ({ page }, info) => {
  const created = createTimedRangeCue(createProjectFromTemplate(standardA3SheetTemplate), {
    role: 'camera', laneId: 'camera_lane_1', frameStart: 1, frameEnd: 144, label: 'OL', camera: { shape: 'overlap' },
  })
  await open(page, await encodeProjectArchive(createProjectDocumentFromCutProject(created.project, { sheetTemplate: standardA3SheetTemplate })))
  const dialog = await edit(page)
  const input = info.project.name.endsWith('-touch') ? 'touch' : 'mouse'
  const buttons = dialog.getByRole('group', { name: '区間一覧のスクロール' })
  await expect(buttons).toHaveCount(0)
  await page.setViewportSize({ width: input === 'touch' ? 390 : 800, height: 480 })
  await activateControl(page, dialog.getByText('区間の分割・尺変更', { exact: true }), input)
  await dialog.getByLabel('区間操作', { exact: true }).selectOption('count')
  await dialog.getByLabel('区間操作の値', { exact: true }).fill('72')
  await activateControl(page, dialog.getByRole('button', { name: '適用', exact: true }), input)
  await expect(dialog.locator('.cameraIntervalRow')).toHaveCount(72)

  await expect(buttons).toBeVisible()
  const body = dialog.getByRole('region', { name: '撮影指示の編集内容' })
  const up = buttons.getByRole('button', { name: '↑ 上へ' })
  const down = buttons.getByRole('button', { name: '↓ 下へ' })
  const save = dialog.getByRole('button', { name: '更新', exact: true })
  const last = dialog.getByRole('radio', { name: '区間72を波線の区間指示', exact: true })
  const sheet = page.locator('.sheetViewport').first()
  const sheetTop = await sheet.evaluate(element => element.scrollTop)
  await expect(save).toBeInViewport({ ratio: 1 })
  const footerPosition = await save.boundingBox()
  async function scrollToEdge(button: Locator, direction: number) {
    for (let i = 0; i < 72; i++) {
      const { top, max } = await body.evaluate(element => ({ top: element.scrollTop, max: element.scrollHeight - element.clientHeight }))
      if (direction < 0 ? top <= 1 : top >= max - 1) break
      await expect(button).toBeInViewport({ ratio: 1 })
      await activateControl(page, button, input)
      await expect.poll(() => body.evaluate(element => element.scrollTop)).not.toBe(top)
    }
    await expect(button).toBeDisabled()
  }
  await scrollToEdge(up, -1)
  await expect(last).not.toBeInViewport()
  await scrollToEdge(down, 1)
  await expect(last).toBeInViewport({ ratio: 1 })
  expect(await sheet.evaluate(element => element.scrollTop)).toBe(sheetTop)
  expect(await save.boundingBox()).toEqual(footerPosition)
  await activateControl(page, last, input)
  await page.screenshot({ path: info.outputPath('camera-interval-scroll.png') })
  await activateControl(page, save, input)
  await expect(dialog).toHaveCount(0)
  await page.keyboard.press('Enter')
  await expect(dialog.locator('.cameraIntervalRow')).toHaveCount(72)
  await expect(dialog.getByRole('radio', { name: '区間72を波線の区間指示', exact: true })).toHaveAttribute('aria-checked', 'true')
})
