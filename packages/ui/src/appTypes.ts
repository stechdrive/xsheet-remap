import type { CSSProperties } from 'react'
import type { MaterialState, NormalizedRect, SheetHit, SheetImageAlignment, SheetPageImageRef, SheetTemplateGrid, SheetTemplateInputMode, TimedRangeCue, TimelineEvent, TimingKey } from '@xsheet-remap/core'
import type { XdtsData, XdtsImportConflictMode } from '@xsheet-remap/xdts'

export type Panel = 'sheet' | 'template'
export type TimingExportKind = 'xdts' | 'clip' | 'ae-jsx' | 'ae-send'
export interface TimingExportDialogState {
  kind: TimingExportKind
  timingSourceRole: 'action' | 'cell'
  includeSound: boolean
  includeCamera: boolean
}
export interface ExportOperationNotice {
  message: string
  error?: boolean
  directoryPath?: string
}
export interface XdtsImportDialogState {
  fileName: string
  data: XdtsData
  tableIndex: number
  targetRole: 'action' | 'cell'
  includeSound: boolean
  includeCamera: boolean
  conflictMode: XdtsImportConflictMode
  applyCutIdentity: boolean
  expandDuration: boolean
}
export type TemplateDetailTab = 'layout' | 'template' | 'region' | 'display' | 'reference' | 'table' | 'review' | 'json'
export type EditMode = 'new' | 'pen' | 'eraser' | 'text' | 'calibrate'
export type CalibrationPointKind = 'source' | 'target'
export type CalibrationStage = CalibrationPointKind
export type SheetPrecisionWarpDiagnostics = {
  validationCount?: number
  totalAnchorCount: number
  matchedAnchorCount: number
  inlierCount: number
  coverage: number
  confidence: number
  rmsBeforePx: number
  rmsAfterPx: number
  maxDisplacementPx: number
  /** Maximum inverse-warp displacement relative to the template's local x/y grid pitch. */
  maxDisplacementPitchRatio?: number
}

export type SheetPrecisionWarp = {
  version: 1
  bounds: NormalizedRect
  columns: number
  rows: number
  /** Interleaved normalized x/y inverse-warp offsets, row-major by control point. */
  offsets: number[]
  diagnostics: SheetPrecisionWarpDiagnostics
}

export type SheetImageSettings = SheetImageAlignment & {
  precisionWarp?: SheetPrecisionWarp
}

export type WorkspaceStyle = CSSProperties & {
  '--sheet-left-dock-width'?: string
  '--sheet-right-dock-width'?: string
  '--sheet-left-resizer-width'?: string
  '--sheet-right-resizer-width'?: string
  '--template-dock-width'?: string
}

export interface SheetPageImage {
  imageUrl: string | null
  sourceId?: string
  imageRef?: SheetPageImageRef
  settings: SheetImageSettings
}

export interface SheetRangeSelection {
  role: SheetTemplateGrid['role']
  inputMode: SheetTemplateInputMode
  frameStart: number
  frameEnd: number
  anchorFrame: number
  focusFrame: number
  /** Signed entry width. The visible focus may stop at the edge of the sheet. */
  timingStep?: number
  columnId: string
  paperTracks: string[]
  paperTrack?: string
  flowGroupId?: string
  anchorHit: SheetHit
  focusHit: SheetHit
}

export type SheetSelection =
  | { kind: 'none' }
  | { kind: 'cell'; hit: SheetHit; entryStopped?: boolean }
  | { kind: 'range'; range: SheetRangeSelection; entryStopped?: boolean }
  | { kind: 'cue'; cueId: string }

export interface TimingEditSession {
  circleOnInput?: boolean
  target:
    | { kind: 'cell'; hit: SheetHit }
    | { kind: 'range'; range: SheetRangeSelection }
  value: string
  originalValue: string
  cutId: string
  revisionId: string
  correctionLayerId: string
  fontSizePx: number
  fontSizeMode?: TimelineEvent['fontSizeMode']
}

export interface TemplateRegionAnnotationTarget {
  kind: 'template-region'
  pageId: string
  templateId: string
  regionId: string
  targetId?: string
  logicalTargetId: string
  rect: { x: number; y: number; w: number; h: number }
  label: string
}

export interface TimedRangeCueClipboard<Role extends 'sound' | 'camera'> {
  role: Role
  sourceLaneId: string
  sourceFrameStart: number
  sourceFrameEnd: number
  spanFrames: number
  mode: 'copy' | 'cut'
  sourceCueIds: string[]
  items: Array<{
    frameStartOffset: number
    frameEndOffset: number
    label: string
    text: string
    camera?: TimedRangeCue['camera']
    fontSizePx?: number
    secondaryFontSizePx?: number
    fontSizeMode?: TimedRangeCue['fontSizeMode']
    source?: TimedRangeCue['source']
  }>
}

export type SoundCueClipboard = TimedRangeCueClipboard<'sound'>
export type CameraCueClipboard = TimedRangeCueClipboard<'camera'>

export interface SoundCueDialogState {
  mode: 'create' | 'edit'
  cueId?: string
  laneId: string
  frameStart: number
  frameEnd: number
  audioCandidate?: {
    trackId: string
    candidateIds: string[]
    revisionId: string
    cueId?: string
    clips?: { trackId: string; clipId: string }[]
  }
}

export interface CameraCueDialogState {
  mode: 'create' | 'edit'
  cueId?: string
  laneId: string
  frameStart: number
  frameEnd: number
}

export type TimingPasteMode = 'overwrite' | 'insert' | 'repeat-range' | 'repeat-to-end'
export type TimingPasteContent = 'auto' | 'notation' | 'with-bindings'

export interface TimingClipboard {
  role: 'action' | 'cell'
  sourcePaperTracks: string[]
  sourcePaperTrack: string
  spanFrames: number
  sourceFrameStart: number
  sourceFrameEnd: number
  mode: 'copy' | 'cut'
  items: Array<{
    paperTrackOffset: number
    offsetFrames: number
    kind: 'empty' | 'blank' | 'inbetween' | 'reverse' | 'key'
    reference?: boolean | 'triangle' | 'circle'
    keyId?: string
    displayLabel?: string
    paperToken?: string
    createdFrom?: TimingKey['createdFrom']
    requiresExplicitBinding?: boolean
    bindings?: Array<{
      sourceSlotId: string
      sourceSlotPaperTrack: string
      sourceSlotStageId?: string
      sourceSlotCorrectionLayerId?: string
      sourceSlotOccurrenceIndex: number
      sourceSlotTrackNo: number
      cspCellName: string
      assetId?: string
      materialState: MaterialState
    }>
    fontSizePx?: number
    fontSizeMode?: TimelineEvent['fontSizeMode']
    source?: TimelineEvent['source']
  }>
}
