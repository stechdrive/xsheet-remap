import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import initSqlJs from 'sql.js'
import { expect, test } from './fixtures'
import { activateControl } from './input'
import { createProcessClipFixture } from './clip-process-fixture'

test('CLIP composite pixels follow the playhead, a single raw track edit and undo', async ({ page }) => {
  const require = createRequire(import.meta.url)
  const SQL = await initSqlJs({
    wasmBinary: new Uint8Array(readFileSync(require.resolve('sql.js/dist/sql-wasm.wasm'))).buffer,
  })
  const bytes = await createProcessClipFixture(SQL, true)
  await page.goto('./')
  await expect(page.locator('.sheetSvg').first()).toHaveAttribute('data-canvaskit-state', 'active', {
    timeout: 40_000,
  })
  await activateControl(page, page.getByLabel('画面切替', { exact: true }))
  await activateControl(page, page.getByRole('button', { name: '読み込み ›', exact: true }))
  await page
    .locator('input[type=file][accept=".clip"]')
    .setInputFiles({ name: 'colors.clip', mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) })
  const dialog = page.getByRole('dialog', { name: 'CLIPを読み込む' })
  await activateControl(page, dialog.getByRole('button', { name: 'タイムシートに読み込む' }))
  await activateControl(page, page.getByLabel('タイムラインの合成プレビュー', { exact: true }))
  const dock = page.getByRole('region', { name: '合成プレビュー', exact: true })
  const canvas = dock.locator('canvas')
  const clock = dock.getByLabel('プレビューのコマ')
  const pixel = () =>
    canvas.evaluate((c) => [...(c as HTMLCanvasElement).getContext('2d')!.getImageData(32, 24, 1, 1).data])
  await clock.fill('1')
  await expect(canvas).toHaveAttribute('data-rendered-frame', '0', { timeout: 40_000 })
  await expect.poll(pixel).toEqual([255, 0, 0, 255])
  await clock.fill('12')
  await expect(canvas).toHaveAttribute('data-rendered-frame', '11')
  await expect.poll(pixel).toEqual([0, 0, 255, 255])
  await activateControl(page, dock.getByRole('button', { name: '全トラック' }))
  const raw = page.getByRole('region', { name: '全トラックXシート' })
  await activateControl(page, raw.getByTitle('xsheet-remap / LO / 確認 / A 12コマ', { exact: true }))
  await raw.getByLabel('セル指定').selectOption('001')
  await expect.poll(pixel, { timeout: 30_000 }).toEqual([255, 0, 0, 255])
  await activateControl(page, page.getByRole('button', { name: '元に戻す', exact: true }))
  await expect.poll(pixel, { timeout: 30_000 }).toEqual([0, 0, 255, 255])
  await activateControl(page, dock.getByRole('button', { name: '再生', exact: true }))
  await expect.poll(() => clock.inputValue()).not.toBe('12')
  await activateControl(page, dock.getByRole('button', { name: '停止', exact: true }))
  await activateControl(page, dock.getByRole('button', { name: '紙シート' }))
  await expect(page.getByRole('tree', { name: 'CLIPレイヤーツリー' }).getByText('露出中').first()).toBeVisible()
})
