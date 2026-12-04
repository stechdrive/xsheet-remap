import { activeCutProjectFromDocument, assetAbsolutePath, type CutGroupProjectDocument } from '@xsheet-remap/core'
import {
  clipSourceBytes, readClipFile, isTauriHost,
  nativeFileSource,
  projectFileErrorCanRecoverFromBackup,
  readProjectBackup,
  readProjectFile,
  type DocumentFileSource,
} from '@xsheet-remap/adapters'

export interface LoadedProjectDocumentFile {
  document: CutGroupProjectDocument
  projectFilePath: string | null
  recoveredFromBackup: boolean
}

export async function loadProjectDocumentFile({ file, nativePath }: DocumentFileSource): Promise<LoadedProjectDocumentFile> {
  let decodedProject: Awaited<ReturnType<typeof readProjectFile>>
  let recoveredFromBackup = false
  try {
    decodedProject = await readProjectFile(file)
  } catch (primaryError) {
    const backup = nativePath && projectFileErrorCanRecoverFromBackup(primaryError)
      ? await readProjectBackup(nativePath)
      : null
    if (!backup) throw primaryError
    decodedProject = backup
    recoveredFromBackup = true
  }
  return {
    document: await hydrateProjectAssetPreviews(await hydrateLegacyClipTimeline(decodedProject.document)),
    projectFilePath: !recoveredFromBackup ? nativePath ?? null : null,
    recoveredFromBackup,
  }
}

async function hydrateLegacyClipTimeline(document: CutGroupProjectDocument): Promise<CutGroupProjectDocument> {
  const state = document.clipDocument
  if (!state?.source || !state.sourceTimelines?.some(time => !time.motionTracks)) return document
  const data = await readClipFile(clipSourceBytes(state.source.dataUrl), state.source.fileName)
  if (data.fileHash !== state.source.fileHash) throw new Error('保存されたCLIPと読み込み元のハッシュが一致しません。')
  const layers = new Map(data.layers?.map(node => [node.id, node]))
  const times = new Map(data.timelines.map(time => [time.id, time]))
  return { ...document, clipDocument: { ...state,
    importRole: state.importRole ?? activeCutProjectFromDocument(document).logicalSheet.keys.find(key => key.sheetRole)?.sheetRole,
    nodes: state.nodes.map(node => {
      const native = layers.get(node.id)
      return !native?.animationControl ? node : { ...node, animationControl: native.animationControl, savedAnimationEnabled: native.savedAnimationEnabled }
    }),
    sourceTimelines: state.sourceTimelines.map(time => {
      const native = times.get(time.id)
      return !native || time.motionTracks ? time : { ...time, motionTracks: native.motionTracks, currentFrame: native.currentFrame }
    }),
  } }
}

export function projectRuntimeSourceImageUrls(document: CutGroupProjectDocument): Record<string, string> {
  const project = activeCutProjectFromDocument(document)
  const assetUrls = new Map(document.assets.flatMap(asset => asset.thumbnailUrl ? [[asset.assetId, asset.thumbnailUrl] as const] : []))
  return Object.fromEntries(project.sheetView.sources.flatMap(source => {
    const imageUrl = source.assetId ? assetUrls.get(source.assetId) : undefined
    return imageUrl ? [[source.sourceId, imageUrl]] : []
  }))
}

async function hydrateProjectAssetPreviews(document: CutGroupProjectDocument): Promise<CutGroupProjectDocument> {
  if (!isTauriHost()) return document
  return {
    ...document,
    assets: await Promise.all(document.assets.map(async asset => {
      const path = assetAbsolutePath(asset, document.assetRoot)
      return path ? { ...asset, thumbnailUrl: await nativeFileSource(path) } : asset
    })),
  }
}
