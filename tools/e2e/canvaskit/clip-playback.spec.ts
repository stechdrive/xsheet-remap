import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import initSqlJs from 'sql.js'
import type { Locator } from '@playwright/test'
import { expect, test, type Page } from './fixtures'
import { activateControl } from './input'
import { createProcessClipFixture } from './clip-process-fixture'

async function openPreview(page: Page, canvasSize?: { width: number; height: number }) {
  const require = createRequire(import.meta.url)
  const SQL = await initSqlJs({
    wasmBinary: new Uint8Array(readFileSync(require.resolve('sql.js/dist/sql-wasm.wasm'))).buffer,
  })
  const bytes = await createProcessClipFixture(SQL, true, canvasSize)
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
  return { dock, canvas, clock }
}

async function observePlayback(canvas: Locator) {
  return canvas.evaluateHandle((element) => {
    const record = { renders: 0, frames: [] as { n: number; time: number }[] }
    const observe = (prototype: Worker | MessagePort) => {
      const post = prototype.postMessage
      prototype.postMessage = function (
        this: Worker | MessagePort,
        ...args: Parameters<Worker['postMessage']>
      ) {
        if (args[0]?.type === 'render' && 'layers' in args[0]) record.renders++
        return Reflect.apply(post, this, args)
      }
    }
    observe(Worker.prototype)
    observe(MessagePort.prototype)
    new MutationObserver(() => {
      if (element.dataset.presentation === 'playback')
        record.frames.push({ n: Number(element.dataset.renderedFrame), time: performance.now() })
    }).observe(element, { attributes: true, attributeFilter: ['data-rendered-frame'] })
    return record
  })
}

test('@isolated CLIP composite pixels follow a raw track edit and undo, then play in the track sheet at 24 fps', async ({ page }) => {
  const { dock, canvas, clock } = await openPreview(page)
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
  await activateControl(page, dock.getByLabel('ループ'))
  const counts = await observePlayback(canvas)
  // Observe the app's terminal state without repeatedly walking the accessibility tree while it plays.
  const finished = await dock.locator('.clipComposite').evaluateHandle(panel => ({
    status: new Promise<string>(resolve => {
      const observer = new MutationObserver(() => {
        if (panel.getAttribute('data-playback-state') === 'stopped') {
          observer.disconnect()
          resolve(panel.querySelector('[role="status"]')?.textContent ?? '')
        }
      })
      observer.observe(panel, { attributes: true, attributeFilter: ['data-playback-state'] })
    }),
  }))
  await activateControl(page, dock.getByRole('button', { name: '再生', exact: true }))
  expect(await finished.evaluate(result => result.status)).toBe('24 fpsで再生完了')
  const frames = await counts.evaluate(r => r.frames)
  expect(frames.map(f => f.n)).toEqual(Array.from({ length: 13 }, (_, i) => 11 + i))
  expect(Math.abs(frames[12].time - frames[0].time - 500)).toBeLessThan(65)
  await expect(clock).toHaveValue('24')
  await expect(raw.locator('tr[aria-current="step"] th')).toHaveText('24')
  await expect(raw.getByTitle('xsheet-remap / LO / 確認 / A 24コマ', { exact: true })).toHaveAttribute('aria-pressed', 'true')
  await activateControl(page, dock.getByRole('button', { name: '紙シート' }))
  await expect(
    page.getByRole('tree', { name: 'CLIPレイヤーツリー' }).getByText('露出中').first(),
  ).toBeVisible()
})

test('@isolated full-HD CLIP presents every exposure at 24 fps and reuses frames after replay, timing edits and undo', async ({
  page,
}) => {
  const { dock, canvas, clock } = await openPreview(page, { width: 1920, height: 1080 })
  await clock.fill('1')
  await expect(canvas).toHaveAttribute('data-rendered-frame', '0', { timeout: 40_000 })
  const counts = await observePlayback(canvas)
  const reset = () =>
    counts.evaluate((r) => {
      r.frames.length = 0
      r.renders = 0
    })
  const renderCount = () => counts.evaluate((r) => r.renders)
  const start = () => activateControl(page, dock.getByRole('button', { name: '再生', exact: true }))
  const stop = () => activateControl(page, dock.getByRole('button', { name: '停止', exact: true }))
  const center = () =>
    canvas.evaluate((c) =>
      Array.from((c as HTMLCanvasElement).getContext('2d')!.getImageData(960, 540, 1, 1).data),
    )
  for (const pass of [0, 1]) {
    await reset()
    await start()
    await expect
      .poll(() => counts.evaluate((r) => r.frames.length), { timeout: 15_000 })
      .toBeGreaterThanOrEqual(48)
    const frames = await counts.evaluate((r) => r.frames.slice(0, 48))
    expect(frames.map((f) => f.n)).toEqual(Array.from({ length: 48 }, (_, i) => i % 24))
    expect(Math.abs(frames[47].time - frames[0].time - (47 * 1000) / 24)).toBeLessThan(65)
    // Both red, mixed, both blue. Reassigning blue at frame 16 reuses the same composition.
    // The initial red still is already cached.
    const renders = await renderCount()
    expect(renders).toBe(pass === 0 ? 2 : 0)
    await stop()
    const elapsedMs = frames[47].time - frames[0].time
    await test.info().attach(pass ? 'repeat-playback' : 'first-playback', {
      contentType: 'application/json',
      body: JSON.stringify({
        frames: frames.map((f) => f.n),
        elapsedMs,
        fps: 47_000 / elapsedMs,
        additionalComposites: renders,
      }),
    })
    await clock.fill('1')
    await expect(canvas).toHaveAttribute('data-rendered-frame', '0')
  }

  await activateControl(page, dock.getByRole('button', { name: '全トラック' }))
  const raw = page.getByRole('region', { name: '全トラックXシート' })
  await activateControl(page, raw.getByTitle('xsheet-remap / LO / 確認 / A 12コマ', { exact: true }))
  await reset()
  await raw.getByLabel('セル指定').selectOption('001')
  await expect.poll(center, { timeout: 30_000 }).toEqual([255, 0, 0, 255])
  expect(await renderCount()).toBeLessThanOrEqual(1)
  await reset()
  await activateControl(page, page.getByRole('button', { name: '元に戻す', exact: true }))
  await expect.poll(center, { timeout: 30_000 }).toEqual([0, 0, 255, 255])
  expect(await renderCount()).toBe(0)

  await activateControl(page, dock.getByText('再生範囲', { exact: true }))
  await dock.getByLabel('再生開始コマ').fill('5')
  await dock.getByLabel('再生終了コマ').fill('12')
  await activateControl(page, dock.getByLabel('ループ'))
  await clock.fill('1')
  await reset()
  await start()
  await expect(dock.getByRole('status').filter({ hasText: '24 fpsで再生完了' })).toBeVisible()
  expect(await counts.evaluate((r) => r.frames.map((f) => f.n))).toEqual([4, 5, 6, 7, 8, 9, 10, 11])
  expect(await renderCount()).toBe(0)
})

test('@isolated detached preview shares its canvas and cache at 24 fps, zooms and restores after closing', async ({
  page,
}) => {
  const { dock, canvas, clock } = await openPreview(page, { width: 1920, height: 1080 })
  await clock.fill('1')
  await expect(canvas).toHaveAttribute('data-rendered-frame', '0', { timeout: 40_000 })
  const counts = await observePlayback(canvas)
  await activateControl(page, dock.getByLabel('ループ'))
  await activateControl(page, dock.getByRole('button', { name: '再生', exact: true }))
  await expect(dock.getByRole('status').filter({ hasText: '24 fpsで再生完了' })).toBeVisible()
  await clock.fill('1')
  await expect(canvas).toHaveAttribute('data-rendered-frame', '0')
  await counts.evaluate((r) => {
    r.renders = 0
    r.frames.length = 0
  })
  const detach = async () => {
    const child = page.waitForEvent('popup')
    await activateControl(page, dock.getByRole('button', { name: '別ウィンドウで開く' }))
    return await child
  }
  const child = await detach()
  const view = child.getByRole('region', { name: '合成プレビュー', exact: true })
  await expect(view).toBeVisible()
  await expect(dock).toHaveCount(0)
  const preview = view.locator('canvas')
  const pixel = () =>
    preview.evaluate((c) =>
      Array.from((c as HTMLCanvasElement).getContext('2d')!.getImageData(960, 540, 1, 1).data),
    )
  await expect.poll(pixel).toEqual([255, 0, 0, 255])
  const zoom = view.getByLabel('プレビューの表示倍率')
  await zoom.selectOption('1')
  await expect.poll(() => preview.evaluate((c) => c.getBoundingClientRect().width)).toBe(1920)
  await zoom.selectOption('0')
  await child.setViewportSize({ width: 680, height: 520 })
  await expect.poll(() => preview.evaluate((c) => c.getBoundingClientRect().width)).toBeLessThanOrEqual(680)
  await activateControl(child, view.getByRole('button', { name: '再生', exact: true }))
  await expect(view.getByRole('status').filter({ hasText: '24 fpsで再生完了' })).toBeVisible()
  const frames = await counts.evaluate((r) => r.frames)
  expect(frames.map((f) => f.n)).toEqual(Array.from({ length: 24 }, (_, i) => i))
  expect(await counts.evaluate((r) => r.renders)).toBe(0)
  const elapsedMs = frames[23].time - frames[0].time
  expect(Math.abs(elapsedMs - 23_000 / 24)).toBeLessThan(65)
  await test
    .info()
    .attach('detached-playback', {
      contentType: 'application/json',
      body: JSON.stringify({ frames: 24, elapsedMs, fps: 23_000 / elapsedMs, additionalComposites: 0 }),
    })
  await expect.poll(pixel).toEqual([0, 0, 255, 255])
  await activateControl(child, view.getByRole('button', { name: '全トラック' }))
  const raw = page.getByRole('region', { name: '全トラックXシート' })
  await activateControl(page, raw.getByTitle('xsheet-remap / LO / 確認 / A 12コマ', { exact: true }))
  await raw.getByLabel('セル指定').selectOption('001')
  await expect.poll(pixel, { timeout: 30_000 }).toEqual([255, 0, 0, 255])
  await activateControl(child, view.getByRole('button', { name: 'シートに戻す' }))
  await expect(dock).toBeVisible()
  await expect.poll(() => child.isClosed()).toBe(true)
  await expect(clock).toHaveValue('12')
  const reopened = await detach()
  await expect(reopened.getByLabel('プレビューのコマ')).toHaveValue('12')
  await activateControl(page, page.getByRole('button', { name: 'レイヤー', exact: true }))
  await expect(page.locator('#sheet-right-pane')).toBeHidden()
  await reopened.close()
  await expect(dock).toBeVisible()
  await expect(clock).toHaveValue('12')
  await page.evaluate(() => {
    window.open = () => null
  })
  await activateControl(page, dock.getByRole('button', { name: '別ウィンドウで開く' }))
  await expect(dock.getByRole('status').filter({ hasText: 'ポップアップ許可' })).toBeVisible()
  await expect(canvas).toBeVisible()
})
