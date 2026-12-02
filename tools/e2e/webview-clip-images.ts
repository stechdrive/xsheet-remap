import assert from 'node:assert/strict'
import fs from 'node:fs'
import redPixel from './red-pixel.json' with { type: 'json' }
import path from 'node:path'
import { expect, type Page } from '@playwright/test'
import { activeCutProjectFromDocument } from '../../packages/core/src/index'
import { decodeProjectFileBytes } from '../../packages/adapters/src/projectArchive'
import { sha256 } from '../verification/evidence.mjs'
import { referencePng, scanTga, type ClipImageFixture } from './clip-image-fixtures'
import { clipLayerNamed } from './clip-workspace'
import { readRaster } from './raster'

export const existingPng: ClipImageFixture = {
  name: 'native-pixel', fileName: 'native-pixel.png', width: 1, height: 1,
  bytes: Buffer.from(redPixel.base64, 'base64'),
  colors: [[255, 0, 0, 255]], whitePixels: [],
}

export function prepareNativeClipImages(run: string) {
  for (const image of [existingPng, referencePng])
    fs.writeFileSync(path.join(run, 'assets', image.fileName), image.bytes)
  fs.writeFileSync(path.join(run, 'assets', scanTga.fileName), scanTga.bytes.subarray(0, -1))
}

async function saveAndCheckImages(page: Page, projectFile: string, expected: ClipImageFixture[]) {
  const before = sha256(fs.readFileSync(projectFile))
  await page.keyboard.press('Control+s')
  await expect.poll(() => sha256(fs.readFileSync(projectFile))).not.toBe(before)
  const bytes = fs.readFileSync(projectFile)
  const project = activeCutProjectFromDocument((await decodeProjectFileBytes(bytes)).document)
  const images = project.clipDocument!.nodes.filter(node => node.imageDataUrl || node.assetId)
  assert.deepEqual(images.map(node => node.name).sort(), expected.map(image => image.name).sort(), 'saved layers')
  assert.deepEqual(project.assets.map(asset => asset.originalFileName).sort(), expected.map(image => image.fileName).sort(), 'saved assets')
  const layers = []
  for (const image of expected) {
    const node = images.find(node => node.name === image.name)!
    assert.equal(node.kind, 'raster')
    assert.equal(node.parentId, 'slot:slot_A', `saved parent of ${image.name}`)
    assert.equal(project.assets.find(asset => asset.assetId === node.assetId)?.originalFileName, image.fileName)
    assert.ok(node.imageDataUrl?.startsWith('data:'), `missing embedded ${image.fileName}`)
    const encoded = await (await fetch(node.imageDataUrl)).arrayBuffer()
    const raster = await readRaster(new Uint8Array(encoded))
    assert.deepEqual([raster.width, raster.height], [image.width, image.height], image.fileName)
    assert.deepEqual([...raster.data], image.colors.flat(), `straight RGBA of ${image.fileName}`)
    layers.push({ id: node.id, assetId: node.assetId, name: node.name, width: raster.width, height: raster.height, rgba: [...raster.data] })
  }
  return { sha256: sha256(bytes), layers }
}

export async function verifyNativeClipImages(page: Page, run: string, dropIntoFolder: (paths: string[], horizontalFraction?: number) => Promise<void>) {
  const document = path.join(run, 'document.xsr')
  const native = path.join(run, 'assets', existingPng.fileName)
  const batch = [referencePng, scanTga].map(image => path.join(run, 'assets', image.fileName))
  const existing = clipLayerNamed(page, existingPng.name), reference = clipLayerNamed(page, referencePng.name), scan = clipLayerNamed(page, scanTga.name)
  const undo = page.getByRole('button', { name: '元に戻す', exact: true }), redo = page.getByRole('button', { name: 'やり直し', exact: true })
  const layerIds = () => page.locator('.clipLayerPanel [data-clip-layer-id]').evaluateAll(rows => rows.map(row => row.getAttribute('data-clip-layer-id')))

  await dropIntoFolder([native])
  await expect(existing).toBeVisible()
  const original = await layerIds()
  await dropIntoFolder(batch)
  await expect(page.locator('.statusHint').filter({ hasText: /不正|読み込め|破損|切れ|失敗/ })).toBeVisible()
  assert.deepEqual(await layerIds(), original, 'a failed batch must preserve the existing tree')
  const rejected = await saveAndCheckImages(page, document, [existingPng])
  fs.copyFileSync(document, path.join(run, 'rejected-batch.xsr'))
  await page.screenshot({ path: path.join(run, 'screenshots/rejected-batch.png') })
  // Undo must still reach the successful edit made immediately before the error.
  await undo.click()
  await expect(existing).toHaveCount(0)
  await redo.click()
  await expect(existing).toBeVisible()
  assert.deepEqual(await layerIds(), original)

  fs.renameSync(batch[1], path.join(run, 'rejected-' + scanTga.fileName))
  fs.writeFileSync(batch[1], scanTga.bytes)
  // A second gesture in the same folder must be distinct from one OS drop
  // delivered twice by the window and WebView at the very same coordinates.
  await dropIntoFolder(batch, 0.6)
  await expect(reference).toBeVisible()
  await expect(scan).toBeVisible()
  await undo.click()
  await expect(scan).toHaveCount(0)
  assert.deepEqual(await layerIds(), original, 'one Undo must remove the whole batch')
  await redo.click()
  await expect(reference).toBeVisible()
  await expect(scan).toBeVisible()
  const saved = await saveAndCheckImages(page, document, [existingPng, referencePng, scanTga])
  assert.deepEqual(saved.layers[0], rejected.layers[0], 'the existing layer and its pixels must survive retry')
  for (const file of [native, ...batch]) fs.renameSync(file, file + '.offline')
  return { rejected, saved }
}

export async function verifyMissingClipImageWarning(page: Page, run: string) {
  const warning = page.getByRole('dialog', { name: '素材ファイルの確認' })
  await expect(warning).toContainText('登録素材: 3件')
  for (const image of [existingPng, referencePng, scanTga])
    await expect(warning).toContainText(path.join(run, 'assets', image.fileName))
  await page.screenshot({ path: path.join(run, 'screenshots/missing-sources.png') })
  await warning.getByRole('button', { name: '閉じる', exact: true }).click()
  await expect(warning).toHaveCount(0)
}

export async function verifyReopenedClipImages(page: Page) {
  // The test has moved the sources. Check the displayed bitmap as well as the on-disk XSR.
  for (const image of [existingPng, referencePng, scanTga]) {
    await page.getByRole('button', { name: `${image.name}をクイックルック`, exact: true }).click()
    const preview = page.getByRole('dialog', { name: `${image.name}のプレビュー`, exact: true })
    const displayed = preview.locator('img')
    await expect(displayed).toHaveJSProperty('naturalWidth', image.width)
    await expect(displayed).toHaveJSProperty('naturalHeight', image.height)
    const firstPixel = await displayed.evaluate(element => {
      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d')!
      context.drawImage(element, 0, 0)
      return [...context.getImageData(0, 0, 1, 1).data]
    })
    assert.deepEqual(firstPixel, image.colors[0], `preview of ${image.fileName} with its source offline`)
    await preview.getByRole('button', { name: 'プレビューを閉じる', exact: true }).click()
  }
}
