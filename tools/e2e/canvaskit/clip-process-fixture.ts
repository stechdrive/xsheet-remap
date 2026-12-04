import { readFileSync } from 'node:fs'
import type { SqlJsStatic } from 'sql.js'
import { writeClip } from '../../../packages/adapters/src/clip/writer'
import type { ClipRegistrationPlan } from '../../../packages/core/src/index'

export async function createProcessClipFixture(SQL: SqlJsStatic, colors = false, canvas = { width: 64, height: 48 }) {
  const plan: ClipRegistrationPlan = {
    projectId: 'nested-process-fixture',
    folders: ['作画', '確認'].map((name, index) => ({ id: `A${index}`, name: 'A', path: ['LO', name], cels: [{ name: '001', assetId: colors ? 'red' : undefined }, { name: '002', assetId: colors ? 'blue' : undefined }] })),
    timelines: [{
      id: 'cut', name: 'C001', fps: 24, duration: 24,
      tracks: [0, 1].map(index => ({
        folderId: `A${index}`,
        frames: [
          { frame: 0, value: '001' },
          { frame: index ? 8 : 4, value: '002' },
          ...(colors ? [{ frame: 16, value: '002' }] : []),
        ],
      })),
    }],
  }
  return (await writeClip(SQL, new Uint8Array(readFileSync(new URL('../../../packages/adapters/src/clip/blank.clip', import.meta.url))), {
    plan, canvas: { ...canvas, dpi: 150, basisWidth: canvas.width, basisHeight: canvas.height, offsetX: 0, offsetY: 0 }, fit: 'crop', images: colors ? {
      red: { width: 8, height: 8, channels: 4, data: Uint8Array.from({length:256},(_,i)=>[255,0,0,255][i%4]) },
      blue: { width: 8, height: 8, channels: 4, data: Uint8Array.from({length:256},(_,i)=>[0,0,255,255][i%4]) },
    } : {},
  })).bytes
}

export async function createOverflowClipFixture(SQL: SqlJsStatic) {
  const names = Array.from({ length: 12 }, (_, index) => String.fromCharCode(65 + index))
  const plan: ClipRegistrationPlan = {
    projectId: 'overflow-fixture',
    folders: names.map(name => ({ id: name, name, path: ['作画'], cels: [{ name: '001' }] })),
    timelines: [{ id: 'cut', name: 'C001', fps: 24, duration: 24, tracks: names.map(name => ({ folderId: name, frames: [{ frame: 0, value: '001' }] })) }],
  }
  return (await writeClip(SQL, new Uint8Array(readFileSync(new URL('../../../packages/adapters/src/clip/blank.clip', import.meta.url))), {
    plan, canvas: { width: 64, height: 48, dpi: 150, basisWidth: 64, basisHeight: 48, offsetX: 0, offsetY: 0 }, fit: 'crop', images: {},
  })).bytes
}
