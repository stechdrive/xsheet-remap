import type { CutGroupProjectDocument, FileRef, NameNormalizationAssetRename, NameNormalizationAssetRenameResult } from '@xsheet-remap/core'
import { isTauriHost } from './environment'
import { decodeProjectFileBytes, encodeProjectArchive, isXsrProjectFileName, XSR_PROJECT_MIME_TYPE, type DecodedProjectFile } from './projectArchive'
import { browserAssetDataUrl, retainBrowserFiles } from './browserFiles'

export { isTauriHost, isTauriLikeWindow } from './environment'
export * from './sheet-link'
export { MAX_SCAN_PIXELS } from './sheet-link/format'
export { sheetRasterDensity } from './sheetRasterDensity'
export { documentFileKind, openNativeDocumentFile, readNativeDocumentFile, type DocumentFileSource, type DocumentFileKind } from './documentFiles'
export { createTimelineFrameWorker, generateClipFile, inspectClipFile, readClipFile, readTgaPixels, convertTgaToPng } from './clip/runtime'
export { openTimelineFrameReader } from './clip/timeline-frame-reader'
export type { TimelinePixels } from './clip/timeline-frame-session'
export type { ClipWriteOptions, ClipWriteResult } from './clip/writer'
export type { ClipImagePixels } from './clip/raster'
export { browserAssetBytes, browserAssetDataUrl, browserFileForObjectUrl, bytesToDataUrl, fileToFileRef, filesToFileRefs, sha256File, createBrowserFileOwner, retainBrowserFiles, releaseBrowserFileRefs } from './browserFiles'
export { clipSourceDataUrl, clipSourceBytes } from './clip/document-data'
export { previewClipLayer, createClipPreviewSession, readClipAudioFile } from './clip/runtime'
export { createClipPreviewCache } from './clip/preview-cache'
export type { ClipAudioReadResult } from './clip/audio'
export { createPortableArchive, type PortableArchiveFile } from './portableArchive'
export {
  decodeProjectFileBytes,
  encodeProjectArchive,
  isXsrProjectFileName,
  projectDocumentWithoutRuntimePreviews,
  projectFileErrorCanRecoverFromBackup,
  readProjectFile,
  RecoverableProjectFileError,
  XSR_PROJECT_FILE_ACCEPT,
  XSR_PROJECT_FILE_EXTENSION,
  XSR_PROJECT_MIME_TYPE,
  type DecodedProjectFile,
  type EncodeProjectArchiveOptions,
} from './projectArchive'
export {
  closeCurrentNativeWindow,
  configureCurrentNativeWindow,
  currentNativeWindowBounds,
  currentNativeWindowState,
  invokeDesktopCommand,
  listenDesktopEvent,
  nativeFileSource,
  sendAfterEffectsRemap,
  subscribeNativeDragDrop,
  watchCurrentNativeWindowBounds,
  watchCurrentNativeWindowSize,
  writeClipboardText,
  type AfterEffectsSendResult,
  type NativeDragDropPayload,
  type NativeDragDropSource,
  type NativeDropPosition,
  type NativeWindowBounds,
  type NativeWindowLayout,
  type NativeWindowState,
} from './desktopRuntime'

export interface AssetRootCandidate {
  label: string
  path: string
  fromDirectoryDrop: boolean
}

export interface AssetPathCollection {
  roots: AssetRootCandidate[]
  files: FileRef[]
}

export interface AssetDirectoryEntry {
  name: string
  path: string
  relativePath: string
  kind: 'directory' | 'file'
  isSupportedImage: boolean
  size?: number
  lastModified?: number
  objectUrl?: string
}

export interface AssetDirectoryListing {
  rootPath: string
  currentPath: string
  parentPath?: string
  entries: AssetDirectoryEntry[]
}

export interface OpenImageFileRefsOptions {
  initialDirectory?: string
}

export async function openImageFileRefs(options: OpenImageFileRefsOptions = {}): Promise<FileRef[] | null> {
  if (!isTauriHost()) return null
  const { invoke, convertFileSrc } = await import('@tauri-apps/api/core')
  const refs = await invoke<FileRef[]>('open_image_files', {
    initialDirectory: options.initialDirectory,
  })
  return refs.map(ref => ({
    ...ref,
    objectUrl: ref.path ? convertFileSrc(ref.path) : ref.objectUrl,
  }))
}

export async function imageFileRefsFromPaths(paths: string[]): Promise<FileRef[]> {
  if (!isTauriHost() || paths.length === 0) return []
  const { invoke, convertFileSrc } = await import('@tauri-apps/api/core')
  const refs = await invoke<FileRef[]>('image_file_refs_from_paths', { paths })
  return refs.map(ref => ({
    ...ref,
    objectUrl: ref.path ? convertFileSrc(ref.path) : ref.objectUrl,
  }))
}

export async function openAssetRootDirectory(): Promise<string | null> {
  if (!isTauriHost()) return null
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<string | null>('open_asset_root_directory')
}

export async function collectAssetPathDrop(paths: string[], options: { recursive?: boolean; rootPath?: string } = {}): Promise<AssetPathCollection> {
  if (!isTauriHost() || paths.length === 0) return { roots: [], files: [] }
  const { invoke, convertFileSrc } = await import('@tauri-apps/api/core')
  const collection = await invoke<AssetPathCollection>('collect_asset_paths', {
    paths,
    recursive: options.recursive ?? true,
    rootPath: options.rootPath,
  })
  return {
    roots: collection.roots,
    files: collection.files.map(ref => ({
      ...ref,
      objectUrl: ref.path ? convertFileSrc(ref.path) : ref.objectUrl,
    })),
  }
}

export async function listAssetDirectory(rootPath: string, currentPath: string): Promise<AssetDirectoryListing | null> {
  if (!isTauriHost()) return null
  const { invoke, convertFileSrc } = await import('@tauri-apps/api/core')
  const listing = await invoke<AssetDirectoryListing>('list_asset_directory', { rootPath, currentPath })
  return {
    ...listing,
    entries: listing.entries.map(entry => ({
      ...entry,
      objectUrl: entry.kind === 'file' && entry.isSupportedImage ? convertFileSrc(entry.path) : entry.objectUrl,
    })),
  }
}

export function downloadTextFile(text: string, fileName: string, mimeType = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([text], { type: mimeType })
  downloadBlob(blob, fileName)
}

export function downloadJson(value: unknown, fileName: string): void {
  downloadTextFile(`${JSON.stringify(value, null, 2)}\n`, fileName, 'application/json;charset=utf-8')
}

export interface SaveFileResult {
  saved: boolean
  path?: string
}

export interface SaveTextFileOptions {
  filterName?: string
  extensions?: string[]
  defaultExtension?: string
  initialDirectory?: string
}

export interface CspImportPackageFile {
  relativePath: string
  contents: string
}

export interface WriteCspImportPackageInput {
  assetRootPath: string
  outputDirectoryName: string
  files: CspImportPackageFile[]
}

export interface WriteCspImportPackageResult {
  outputDirectoryPath: string
}

export interface NativePathStatus {
  path: string
  exists: boolean
  isDirectory: boolean
  isFile: boolean
}

export async function saveTextFile(
  text: string,
  fileName: string,
  mimeType = 'text/plain;charset=utf-8',
  options: SaveTextFileOptions = {},
): Promise<SaveFileResult> {
  if (isTauriHost()) {
    const { invoke } = await import('@tauri-apps/api/core')
    const path = await invoke<string | null>('save_text_file', {
      fileName,
      contents: text,
      filterName: options.filterName,
      extensions: options.extensions,
      defaultExtension: options.defaultExtension,
      initialDirectory: options.initialDirectory,
    })
    return path ? { saved: true, path } : { saved: false }
  }
  downloadTextFile(text, fileName, mimeType)
  return { saved: true }
}

export async function saveBinaryFile(
  bytes: Uint8Array,
  fileName: string,
  mimeType = 'application/octet-stream',
  options: SaveTextFileOptions = {},
): Promise<SaveFileResult> {
  if (isTauriHost()) {
    const { invoke } = await import('@tauri-apps/api/core')
    const path = await invoke<string | null>('save_binary_file', {
      fileName,
      contentsBase64: bytesToBase64(bytes),
      filterName: options.filterName,
      extensions: options.extensions,
      defaultExtension: options.defaultExtension,
      initialDirectory: options.initialDirectory,
    })
    return path ? { saved: true, path } : { saved: false }
  }
  const copy = new Uint8Array(bytes)
  downloadBlob(new Blob([copy.buffer as ArrayBuffer], { type: mimeType }), fileName)
  return { saved: true }
}

export async function writeTextFile(path: string, text: string): Promise<SaveFileResult> {
  if (!isTauriHost()) return { saved: false }
  const { invoke } = await import('@tauri-apps/api/core')
  await invoke('write_text_file', { path, contents: text })
  return { saved: true, path }
}

export async function writeBinaryFile(path: string, bytes: Uint8Array): Promise<SaveFileResult> {
  if (!isTauriHost()) return { saved: false }
  const { invoke } = await import('@tauri-apps/api/core')
  await invoke('write_binary_file', { path, contentsBase64: bytesToBase64(bytes) })
  return { saved: true, path }
}

export async function saveProjectFile(
  document: CutGroupProjectDocument,
  fileName: string,
  options: Pick<SaveTextFileOptions, 'initialDirectory'> & { createdWith?: string } = {},
): Promise<SaveFileResult> {
  const release = retainBrowserFiles(document)
  try {
    if (!isXsrProjectFileName(fileName)) throw new Error('XSRプロジェクトのファイル名は.xsrで終わる必要があります。')
    const tauriHost = isTauriHost()
    const archiveDocument = tauriHost ? document : await documentWithBrowserAssetPreviews(document)
    const bytes = await encodeProjectArchive(archiveDocument, {
      createdWith: options.createdWith,
      includeAssetPreviews: !tauriHost,
    })
    if (tauriHost) {
      const { invoke } = await import('@tauri-apps/api/core')
      const path = await invoke<string | null>('save_project_file', {
        fileName,
        contentsBase64: bytesToBase64(bytes),
        initialDirectory: options.initialDirectory,
      })
      return path ? { saved: true, path } : { saved: false }
    }
    const copy = new Uint8Array(bytes)
    downloadBlob(new Blob([copy.buffer as ArrayBuffer], { type: XSR_PROJECT_MIME_TYPE }), fileName)
    return { saved: true }
  } finally { release() }
}

async function documentWithBrowserAssetPreviews(document: CutGroupProjectDocument): Promise<CutGroupProjectDocument> {
  const assets = []
  for (const asset of document.assets) {
    const dataUrl = await browserAssetDataUrl(asset.thumbnailUrl)
    const persistedAsset = { ...asset }
    if (dataUrl) persistedAsset.thumbnailUrl = dataUrl
    else delete persistedAsset.thumbnailUrl
    assets.push(persistedAsset)
  }
  return { ...document, assets }
}

export async function writeProjectFile(
  path: string,
  document: CutGroupProjectDocument,
  options: { createdWith?: string } = {},
): Promise<SaveFileResult> {
  if (!isTauriHost()) return { saved: false }
  if (!isXsrProjectFileName(path)) throw new Error('XSRプロジェクトの保存先は.xsrで終わる必要があります。')
  const bytes = await encodeProjectArchive(document, { createdWith: options.createdWith })
  const { invoke } = await import('@tauri-apps/api/core')
  await invoke('write_project_file', { path, contentsBase64: bytesToBase64(bytes) })
  return { saved: true, path }
}

export async function readProjectBackup(path: string): Promise<DecodedProjectFile | null> {
  if (!isTauriHost()) return null
  const { invoke } = await import('@tauri-apps/api/core')
  const contentsBase64 = await invoke<string | null>('read_project_backup', { path })
  return contentsBase64 ? decodeProjectFileBytes(base64ToBytes(contentsBase64)) : null
}

export async function writeCspImportPackage(input: WriteCspImportPackageInput): Promise<WriteCspImportPackageResult> {
  if (!isTauriHost()) throw new Error('CSP自動登録パッケージの書き出しはデスクトップ版でのみ使えます。')
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<WriteCspImportPackageResult>('write_csp_import_package', {
    assetRootPath: input.assetRootPath,
    outputDirectoryName: input.outputDirectoryName,
    files: input.files,
  })
}

export async function openDirectoryInFileManager(path: string): Promise<void> {
  if (!isTauriHost()) return
  const { invoke } = await import('@tauri-apps/api/core')
  await invoke('open_directory_in_file_manager', { path })
}

export async function statNativePaths(paths: string[]): Promise<NativePathStatus[]> {
  if (!isTauriHost() || paths.length === 0) return []
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<NativePathStatus[]>('stat_native_paths', { paths })
}

export function saveJsonFile(value: unknown, fileName: string, options: Pick<SaveTextFileOptions, 'initialDirectory'> = {}): Promise<SaveFileResult> {
  return saveTextFile(`${JSON.stringify(value, null, 2)}\n`, fileName, 'application/json;charset=utf-8', {
    filterName: 'JSON',
    extensions: ['json'],
    defaultExtension: 'json',
    initialDirectory: options.initialDirectory,
  })
}

export async function confirmUserAction(
  message: string,
  options: { title?: string; okLabel?: string; cancelLabel?: string } = {},
): Promise<boolean> {
  if (isTauriHost()) {
    const { invoke } = await import('@tauri-apps/api/core')
    return invoke<boolean>('confirm_user_action', {
      title: options.title ?? '確認',
      message,
      okLabel: options.okLabel,
      cancelLabel: options.cancelLabel,
    })
  }
  return window.confirm(message)
}

export async function renameMaterialFiles(renames: NameNormalizationAssetRename[]): Promise<NameNormalizationAssetRenameResult[]> {
  const operations = renames
    .filter(rename => rename.canRename && rename.currentPath && rename.nextPath)
    .map(rename => ({
      assetId: rename.assetId,
      currentPath: rename.currentPath as string,
      nextPath: rename.nextPath as string,
      nextFileName: rename.nextFileName,
    }))
  if (operations.length === 0) return []
  if (!isTauriHost()) {
    return operations.map(operation => ({
      assetId: operation.assetId,
      renamed: false,
      error: 'デスクトップ版でのみ実ファイル名を変更できます。',
    }))
  }
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<NameNormalizationAssetRenameResult[]>('rename_material_files', { operations })
}

export async function readJsonFile<T>(file: File): Promise<T> {
  return JSON.parse(await file.text()) as T
}

export function printToPdf(): void {
  window.print()
}

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 500)
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, offset + chunkSize)
    binary += String.fromCharCode(...chunk)
  }
  return btoa(binary)
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}
