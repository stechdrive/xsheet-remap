import { isRenderableSheetTemplateGridRegion, isTimelineProjectingSheetTemplateGridRegion, resolveCameraInstructionPoints, resolveSheetTemplateGridLayout, type SheetHit } from '@xsheet-remap/core';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { useCanvasKitPaper } from './useCanvasKitPaper'
import { uiText } from './i18n';
import { clampTextFontSizePx } from './sheetTextLayout';
import { getSheetPageImage } from './sheetImages';
import { isPaperSheetTemplate } from './standardSheetTemplate'
import { rangeRectsForPage } from './sheetInteraction';
import { isPointEventRangeForUi, rangePaperTracks, sameSheetHitCell } from './timingEditing';
import { SheetSvgText } from './SheetSvgText';
import { SheetImageLayer } from './SheetTemplateLayers';
import { AutoCalibrationGuideOverlay, CalibrationQuadEditor, CellAssetPreview, GridOverlay, MetadataTextLayer, OverlayPaperTrackInteractionLayer, OverlayPaperTrackLayer, TemplateChrome, WorkRangeOverlay, overlayColumnsForPage, overlayRangeRectsForPage, rectForHit, shouldSuppressRectUnderActiveOverlay } from './app-sheet-layers';
import { AnnotationTextLayer } from './sheet-panel-annotation';
import { HoverCellOverlay, PaperTrackEditorPopover, StackGuideOverlay, StackGuideSvgLayer } from './app-stack-guides';
import { SheetContextMenu } from './SheetContextMenu'
import { SheetContextSubmenu } from './SheetContextSubmenu'
import { SheetColumnAddMenuItems } from './SheetColumnAddMenuItems'
import { sheetColumnRoleLabel, type SheetColumnRole } from './sheetColumnModel'
import { TimelineLaneInsertionOverlay } from './TimelineLaneInsertionOverlay'
import type { SheetCanvasController } from './app-sheet-canvas-controller'
import { SelectedCellCue, SheetDropTargetCue, SheetRangeBoundaryCue, SheetRangeFillCue, mergeAdjacentRangeRects } from './sheet-selection-visuals'
import { SheetMetadataEditor } from './SheetMetadataEditor'
import { SoundCueLayer } from './SoundCueLayer'
import { CameraCueLayer } from './CameraCueLayer'
import { TimelineMemoLayer } from './TimelineMemoLayer'
import { SheetRevisionReferenceLayer } from './SheetRevisionReferenceLayer'
import { SheetProcessReferenceLayer } from './SheetProcessReferenceLayer'
import { PaperCellCarryLayer } from './PaperCellCarryLayer'
import { TimingContinuationLayer } from './TimingContinuationLayer'
import { baseTimingProcessId, clipTrackExposures, processTimingDifferences, sheetTimingRoleForEvent } from '@xsheet-remap/core'
import { isDirectAnnotationMode, resolveSheetInteractionOwner } from './sheetInteractionOwnership'
import { TimelineLaneEditorPopover } from './TimelineLaneEditorPopover'
import { PageAnnotationInputSurface } from './PageAnnotationInputSurface'
import { CommittedAnnotationCanvas } from './CommittedAnnotationCanvas'
import { SheetRenderWindowContext } from './useSheetRenderWindow'
import { SheetPlayheadOverlay } from './SheetPlayheadOverlay'
import { SheetTimingEventLayer } from './SheetTimingEventLayer'
import { SheetTimingDragPreview, TimingDragStatus } from './SheetTimingDragPreview'
import type { SheetInputTextRenderItem } from './sheetRenderModel'
import { SheetActionCellTransferGhost } from './SheetActionCellTransferGhost'

const EMPTY_REFERENCE_ITEMS: SheetInputTextRenderItem[] = []

function SheetPageSurface({
  pageId,
  interactionOwner,
  width,
  height,
  children,
}: {
  pageId: string
  interactionOwner: string
  width: number
  height: number
  children: (host: HTMLDivElement | null) => ReactNode
}) {
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const paperRef = useRef<HTMLDivElement | null>(null)
  const setPaperHost = useCallback((element: HTMLDivElement | null) => { paperRef.current = element; setHost(element) }, [])
  useCanvasKitPaper(paperRef)
  return <div
    className="sheetPageSurface"
    data-page-id={pageId}
    data-sheet-interaction-owner={interactionOwner}
    style={{ width: `${width}px`, height: `${height}px` }}
    ref={setPaperHost}
  >
    {children(host)}
  </div>
}

export function SheetCanvasView({ controller }: { controller: SheetCanvasController }) {
  const {
    props, columnMenuContext, startColumnInsert, timelineLaneInsertRequest, setTimelineLaneInsertRequest, draftRange, setDraftRange, hoveredHit, dropTargetPreview,
    textCursorBadge, contextMenu, paperTrackHeaderMenu, overlayPaperTrackMenu, stackGuideHeaderMenu, timedRangeLaneHeaderMenu, stackGuideInsertRequest,
    setStackGuideInsertRequest, stackGuideDropPreview, setStackGuideDropPreview, paperTrackEditor, setPaperTrackEditor, timelineLaneEditor, setTimelineLaneEditor, overlayTrackDrag,
    setOverlayTrackDrag, timelineEventDrag, setTimelineEventDrag, timingMoveSource, timingMovePlan, pendingTimelineEventDrag, soundCueDrag, hoveredSoundCueId, soundCueHoverAnchor,
    cameraCueDrag, hoveredCameraCueId, cameraCueHoverAnchor,
    activeOverlayPaperTrack, setActiveOverlayPaperTrack,
    draftCalibration, viewportRef, pageStackRef, sheetSvgRefs, zoom, isContinuousCanvas, renderWindowState,
    displayDurationFrames, templateTrackNames, timelineLanes, sheetPageSize, sheetPageWidth, sheetPageHeight, frameOperationContext,
    overlayTracks, sheetRenderModelContext, referenceRenderModelContext, eventRectsByPage, referenceOnlyItemsByPage, continuationItemsByPage,
    referenceEventRectsByPage, referenceContinuationItemsByPage, referenceAnnotationRenderItemsByPage,
    annotationStrokeRenderItemsByPage, annotationTextRenderItemsByPage, timelineMemoItems, soundCues, soundCueLayoutsByPage, cameraCues, calibrationMetrics,
    isCalibratingSheet, updateStackGuideDropPreview, clearHover,
    selectPaperTrackColumn, handlePointerDown, handleTimedRangeDoubleClick, handleTimelineEventPointerDown, handleTimelineEventPointerMove, handleTimelineEventPointerUp,
    handleTimelineEventPointerCancel, calibrationPointsForPage, handleCalibrationHandlePointerDown, handlePointerMove, handleContextMenu, runContextMenuAction,
    handleSoundCuePointerDown, handleSoundCuePointerMove, finishSoundCuePointer, handleSoundCueDoubleClick, handleSoundCuePointerEnter, handleSoundCuePointerLeave,
    handleCameraCuePointerDown, handleCameraCuePointerMove, finishCameraCuePointer, handleCameraCueDoubleClick, handleCameraCuePointerEnter, handleCameraCuePointerLeave,
    runPaperTrackHeaderMenuAction, runOverlayPaperTrackMenuAction, runTimedRangeLaneHeaderMenuAction, openPaperTrackRenameEditor, openAddOverlayPaperTrackEditor,
    openTimelineLaneEditor, submitTimelineLaneEditor,
    openOverlayPaperTrackEditor, openOverlayPaperTrackMenu, submitPaperTrackEditor, handlePointerUp, handleDrop, handleDragOver,
    handleViewportDragOver, handleViewportDragLeave, handleViewportDrop, handleViewportPointerDown,
    handlePointerDownCapture, handlePointerMoveCapture, handlePointerUpCapture, handlePointerCancelCapture, handleLostPointerCapture,
    contextProcessMove, contextProcessMoveOptions, canCopyContextRange,
    canPasteContextOverwrite, canPasteContextInsert, canPasteContextRepeatRange, canPasteContextRepeatToEnd, canEncloseEntries, canClearEnclosures, hasSheetContextMenuItems,
    overlayPaperTrackMenuTrack, hoverPreviewItems, hoverPreviewPosition, activeRange, soundContext, cameraContext, timelineMemoContext, viewportClassName,
  } = controller
  const bands = useMemo(() => {
    if (!props.clipBands) return []
    const base = baseTimingProcessId(props.project), origin = props.project.logicalSheet.frameOrigin
    const processes = props.project.correctionLayers.filter(p=>p.layerId!==base)
    return (['action','cell'] as const).flatMap(role=>clipTrackExposures(props.project,props.activeCutId,role).flatMap(track=>{
      const index = processes.findIndex(p=>p.layerId===track.slot?.correctionLayerId)
      if(index<0 || !track.slot) return []
      const column=track.slot.paperTrack
      const cels=new Set(props.project.clipDocument?.nodes.filter(n=>n.parentId===track.node.id).map(n=>n.name))
      return track.frames.flatMap((key,i)=>key.value===null || !cels.has(key.value) ? [] : [{
        paperTrack:column,role,frameStart:key.frame+origin,frameEnd:(track.frames[i+1]?.frame ?? props.project.logicalSheet.durationFrames+props.project.logicalSheet.workRange.postRollFrames)+origin-1,
        index,count:processes.length,name:processes[index].label,visible:track.visible
      }])
    }))
  },[props.clipBands,props.project,props.activeCutId])
  const processDifferences = useMemo(() => props.clipShowProcessDifferences ? processTimingDifferences(props.project) : [], [props.clipShowProcessDifferences, props.project])
  const hoveredSoundCue = props.project.timedRangeCues.find(cue => cue.cueId === hoveredSoundCueId) ?? null
  const soundCueHoverStyle = soundCueHoverAnchor ? {
    left: `${Math.max(8, Math.min(soundCueHoverAnchor.x + 14, (typeof window === 'undefined' ? 1024 : window.innerWidth) - 268))}px`,
    top: `${Math.max(8, Math.min(soundCueHoverAnchor.y + 14, (typeof window === 'undefined' ? 768 : window.innerHeight) - 180))}px`,
  } : undefined
  const hoveredCameraCue = props.project.timedRangeCues.find(cue => cue.cueId === hoveredCameraCueId) ?? null
  const hoveredCameraPoints = hoveredCameraCue
    ? resolveCameraInstructionPoints(hoveredCameraCue.camera, hoveredCameraCue.frameStart, hoveredCameraCue.frameEnd)
    : []
  const cameraCueHoverStyle = cameraCueHoverAnchor ? {
    left: `${Math.max(8, Math.min(cameraCueHoverAnchor.x + 14, (typeof window === 'undefined' ? 1024 : window.innerWidth) - 268))}px`,
    top: `${Math.max(8, Math.min(cameraCueHoverAnchor.y + 14, (typeof window === 'undefined' ? 768 : window.innerHeight) - 180))}px`,
  } : undefined
  const contextTimelineMemoIds = contextMenu?.timelineMemoIds ?? []
  const transferTargetLabel = sheetColumnRoleLabel(props.template, 'cell')
  const transferMenuLabel = `${transferTargetLabel}欄に転記…`
  const transferMenuTitle = `${sheetColumnRoleLabel(props.template, 'action')}欄を自動採番して${transferTargetLabel}欄に転記`
  const columnAddRole = columnMenuContext?.role
  const columnAddItems = columnAddRole && ['action', 'cell', 'sound', 'camera'].includes(columnAddRole)
    ? <SheetColumnAddMenuItems template={props.template} role={columnAddRole as SheetColumnRole} regionId={columnMenuContext?.regionId}
      onAdd={kind => startColumnInsert(kind, columnMenuContext)} /> : null
  const interactionOwner = resolveSheetInteractionOwner({
    editMode: props.editMode,
    selectedTimelineMemoId: props.selectedTimelineMemoId,
    editingTextAnnotationId: props.editingTextAnnotationId,
  })
  const pageAnnotationCaptureActive = interactionOwner === 'page-annotation'
  const semanticHotspotsBlocked = isDirectAnnotationMode(props.editMode)
  const selectedTextItem = props.selectedHit?.pageId
    ? eventRectsByPage.get(props.selectedHit.pageId)?.find(item => item.event.frame === props.selectedHit?.frame
      && item.event.paperTrack === props.selectedHit.paperTrack && sheetTimingRoleForEvent(item.event) === props.selectedHit.role)
    : undefined

  return (
    <div
      ref={viewportRef}
      className={viewportClassName}
      tabIndex={-1}
      data-workspace-keyboard-scope="sheet"
      data-input-modality={props.touchInputActive ? 'touch' : undefined}
      data-touch-range-selection={props.touchRangeSelectionMode ? 'true' : undefined}
      data-transfer-preview={props.actionCellTransferGhost ? 'true' : undefined}
      onContextMenuCapture={props.actionCellTransferGhost ? event => { event.preventDefault(); event.stopPropagation() } : undefined}
      onClickCapture={props.actionCellTransferGhost ? event => event.stopPropagation() : undefined}
      onDoubleClickCapture={props.actionCellTransferGhost ? event => event.stopPropagation() : undefined}
      onPointerDownCapture={props.actionCellTransferGhost ? event => event.stopPropagation() : handlePointerDownCapture}
      onPointerMoveCapture={handlePointerMoveCapture}
      onPointerUpCapture={handlePointerUpCapture}
      onPointerCancelCapture={handlePointerCancelCapture}
      onLostPointerCapture={handleLostPointerCapture}
      onPointerDown={handleViewportPointerDown}
      onDragOver={handleViewportDragOver}
      onDragLeave={handleViewportDragLeave}
      onDrop={event => void handleViewportDrop(event)}
    >
      {!timelineEventDrag && props.showInputContent && selectedTextItem?.textLayout.overflow && <div className="timingCellFullLabel" role="status">
        <span>シート記載：{selectedTextItem.displayLabel}</span>
      </div>}
      <div ref={pageStackRef} className={`sheetPageStack ${props.sheetView.viewMode}`}>
        {renderWindowState.displayPages.map(page => {
          if (!renderWindowState.mountedPageIds.has(page.pageId)) return <figure
            key={page.pageId} className="sheetPage" data-sheet-page-slot={page.pageId}
            ref={renderWindowState.pageRef(page.pageId)}
            style={{ minWidth: sheetPageWidth, height: sheetPageHeight }} aria-hidden="true"
          />
          const isCalibrating = isCalibratingSheet
          const pageImage = getSheetPageImage(props.sheetView, props.runtimeSourceImageUrls, page.pageId, props.template)
          const paperImageVisible = isPaperSheetTemplate(props.template) && props.showTemplate && Boolean(pageImage.imageUrl) && pageImage.settings.opacity > 0
          const strokeRenderItems = !isCalibrating && props.showAnnotations ? annotationStrokeRenderItemsByPage.get(page.pageId) ?? [] : []
          const textAnnotations = !isCalibrating && props.showAnnotations ? annotationTextRenderItemsByPage.get(page.pageId) ?? [] : []
          const activeOverlayTrack = !isCalibrating && activeOverlayPaperTrack
            ? overlayTracks.find(track => track.paperTrack === activeOverlayPaperTrack)
            : undefined
          const activeOverlayColumns = activeOverlayTrack ? overlayColumnsForPage(props.template, props.project, activeOverlayTrack, page) : []
          const eventRects = isCalibrating ? [] : eventRectsByPage.get(page.pageId) ?? []
          const continuationItems = isCalibrating ? [] : continuationItemsByPage.get(page.pageId) ?? []
          const calibrationPoints = calibrationPointsForPage(page, pageImage.settings)
          const calibrationDebugOverlay = isCalibrating && props.autoCalibrationOverlay?.pageId === page.pageId
            ? props.autoCalibrationOverlay
            : null
          const showTemplateLines = props.showTemplateGuides && !isCalibrating
          const showTemplateLabels = props.showTemplateLabels && !isCalibrating
          const showInputContent = props.showInputContent && !isCalibrating
          const displayImageSettings = { ...pageImage.settings, calibration: { ...(pageImage.settings.calibration ?? { enabled: false }), points: calibrationPoints } }
          const hoverMatchesSelection = Boolean(hoveredHit && props.selectedHit && sameSheetHitCell(hoveredHit, props.selectedHit))
          const rawHoverRect = !isCalibrating && !hoverMatchesSelection && hoveredHit?.pageId === page.pageId ? rectForHit(props.project, props.template, hoveredHit) : null
          const hoverTrack = hoveredHit?.paperTrack ? props.project.logicalSheet.paperTracks.find(track => track.paperTrack === hoveredHit.paperTrack) : undefined
          const hoverRect = rawHoverRect && !shouldSuppressRectUnderActiveOverlay(hoverTrack, rawHoverRect, activeOverlayColumns) ? rawHoverRect : null
          const rawDropTargetRect = !isCalibrating && dropTargetPreview?.hit.pageId === page.pageId
            ? rectForHit(props.project, props.template, dropTargetPreview.hit)
            : null
          const dropTargetTrack = dropTargetPreview?.hit.paperTrack
            ? props.project.logicalSheet.paperTracks.find(track => track.paperTrack === dropTargetPreview.hit.paperTrack)
            : undefined
          const dropTargetRect = rawDropTargetRect && !shouldSuppressRectUnderActiveOverlay(dropTargetTrack, rawDropTargetRect, activeOverlayColumns)
            ? rawDropTargetRect
            : null
          const rawSelectedRect = !isCalibrating && props.selectedHit?.pageId === page.pageId ? rectForHit(props.project, props.template, props.selectedHit) : null
          const selectedTrack = props.selectedHit?.paperTrack ? props.project.logicalSheet.paperTracks.find(track => track.paperTrack === props.selectedHit?.paperTrack) : undefined
          const selectedRect = rawSelectedRect && !shouldSuppressRectUnderActiveOverlay(selectedTrack, rawSelectedRect, activeOverlayColumns) ? rawSelectedRect : null
          const normalRangeRects = !isCalibrating && activeRange
            ? rangeRectsForPage(props.template, activeRange, page, {
                paperTracks: templateTrackNames,
                timelineLanes,
                durationFrames: page.frameEnd - page.frameStart + 1,
                frameOrigin: isContinuousCanvas ? page.frameStart : props.template.defaults.frameOrigin,
                layoutOverrides: props.project.sheetView.layoutOverrides,
              })
                .filter(rect => !shouldSuppressRectUnderActiveOverlay(undefined, rect, activeOverlayColumns))
            : []
          const overlayRangeRects = !isCalibrating && activeRange
            ? rangePaperTracks(activeRange).flatMap(paperTrack => {
                const track = overlayTracks.find(item => item.paperTrack === paperTrack)
                return track
                  ? overlayRangeRectsForPage(props.template, props.project, track, activeRange.frameStart, activeRange.frameEnd, page)
                  : []
              })
            : []
          const rangeRects = [...normalRangeRects, ...overlayRangeRects]
          const rangeBoundaryRects = mergeAdjacentRangeRects(rangeRects)
          const selectionSurface = { widthPx: sheetPageWidth, heightPx: sheetPageHeight }
          const playheadRegion = props.template.regions.find(region => isTimelineProjectingSheetTemplateGridRegion(region) && (region.grid.role === 'action' || region.grid.role === 'cell'))
          const playheadLayout = playheadRegion ? resolveSheetTemplateGridLayout(props.template, playheadRegion, {
            paperTracks: templateTrackNames,
            timelineLanes,
            durationFrames: page.frameEnd - page.frameStart + 1,
            frameOrigin: isContinuousCanvas ? page.frameStart : props.template.defaults.frameOrigin,
            layoutOverrides: props.project.sheetView.layoutOverrides,
          }) : null

          const pageAccessibleLabel = isContinuousCanvas
            ? uiText.sheet.surfaceCaption(page.frameStart, page.frameEnd)
            : uiText.sheet.pageCaption(page.pageIndex + 1, page.frameStart, page.frameEnd)

          return (
            <figure
              key={page.pageId}
              data-sheet-page-slot={page.pageId}
              ref={renderWindowState.pageRef(page.pageId)}
              className={page.pageIndex === props.activePageIndex ? 'sheetPage active' : 'sheetPage'}
              aria-label={pageAccessibleLabel}
            >
              <SheetPageSurface pageId={page.pageId} interactionOwner={interactionOwner} width={sheetPageWidth} height={sheetPageHeight}>
                {editorHost => <SheetRenderWindowContext.Provider value={renderWindowState.renderWindow}>
                <svg
                  viewBox="0 0 1 1"
                  preserveAspectRatio="none"
                  className={[
                    'sheetSvg',
                    draftCalibration?.pageId === page.pageId ? 'calibrationDragging' : '',
                    props.editMode === 'text' && interactionOwner !== 'timeline-memo' ? 'textAnnotationMode' : '',
                    props.editMode === 'text' && pageAnnotationCaptureActive && !props.editingTextAnnotationId ? 'textAnnotationPlacementMode' : '',
                  ].filter(Boolean).join(' ')}
                  data-page-id={page.pageId}
                  ref={element => {
                    if (element) {
                      sheetSvgRefs.current[page.pageId] = element
                    } else {
                      delete sheetSvgRefs.current[page.pageId]
                    }
                  }}
                  style={{ width: `${sheetPageWidth}px`, height: `${sheetPageHeight}px` }}
                  onPointerDown={event => handlePointerDown(event, page)}
                  onDoubleClick={event => handleTimedRangeDoubleClick(event, page)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={() => {
                    setDraftRange(null)
                    setTimelineEventDrag(null)
                    props.onStatusHint('sheet-drag', null)
                    clearHover()
                  }}
                  onPointerLeave={clearHover}
                  onDragOver={event => handleDragOver(event, page)}
                  onDrop={event => void handleDrop(event, page)}
                  onDragStart={event => event.preventDefault()}
                  onContextMenu={event => handleContextMenu(event, page)}
                  aria-label={isContinuousCanvas ? uiText.sheet.canvasSurfaceLabel : page.pageIndex === 0 ? uiText.sheet.canvasLabel : uiText.sheet.canvasPageLabel(page.pageIndex + 1)}
                >
                  <rect className="sheetPaperBackground" x="0" y="0" width="1" height="1" fill={props.template.theme.paper.color} />
                  {props.showTemplate && pageImage.imageUrl && (
                    <SheetImageLayer
                      imageUrl={pageImage.imageUrl}
                      imageSettings={displayImageSettings}
                      template={props.template}
                      forceRaw={isCalibrating}
                      preview
                    />
                  )}
                  {(showTemplateLines || showTemplateLabels) && <TemplateChrome template={props.template} paperTracks={templateTrackNames} timelineLanes={timelineLanes} durationFrames={displayDurationFrames} layoutOverrides={props.project.sheetView.layoutOverrides} showLines={showTemplateLines} showLabels={showTemplateLabels}
                    project={props.project} page={page} context={sheetRenderModelContext} editorHost={editorHost} />}
                  {(showTemplateLines || showTemplateLabels) && props.template.regions.filter(isRenderableSheetTemplateGridRegion).map(region => (
                    <GridOverlay key={region.regionId} template={props.template} region={region} paperTracks={templateTrackNames} timelineLanes={timelineLanes} durationFrames={page.frameEnd - page.frameStart + 1} frameOrigin={isContinuousCanvas ? page.frameStart : props.template.defaults.frameOrigin} pageFrameStart={page.frameStart}
                      cutFrameOrigin={props.project.logicalSheet.frameOrigin} fps={props.project.logicalSheet.fps} paperImageVisible={paperImageVisible}
                      layoutOverrides={props.project.sheetView.layoutOverrides} showLines={showTemplateLines} showLabels={showTemplateLabels} />
                  ))}
                  {showInputContent && props.referenceProject && referenceRenderModelContext && (
                    <SheetRevisionReferenceLayer
                      project={props.referenceProject}
                      template={props.template}
                      page={page}
                      paperTracks={templateTrackNames}
                      pageSize={sheetPageSize}
                      surface={selectionSurface}
                      context={referenceRenderModelContext}
                      opacity={props.referenceOpacity}
                      events={referenceEventRectsByPage.get(page.pageId) ?? []}
                      continuationItems={referenceContinuationItemsByPage.get(page.pageId) ?? []}
                      annotationRenderItems={referenceAnnotationRenderItemsByPage.get(page.pageId) ?? { strokes: [], texts: [] }}
                    />
                  )}
                  {showInputContent && <MetadataTextLayer context={sheetRenderModelContext} project={props.project} page={page} />}
                  {showInputContent && <TimingContinuationLayer items={continuationItems} pageSize={sheetPageSize} />}
                  {showTemplateLines && (
                    <WorkRangeOverlay
                      context={sheetRenderModelContext}
                      page={page}
                    />
                  )}
                  {!isCalibrating && overlayTracks.length > 0 && (
                    <OverlayPaperTrackLayer
                      context={sheetRenderModelContext}
                      page={page}
                      paperImageVisible={paperImageVisible}
                      activePaperTrack={activeOverlayPaperTrack}
                      drag={overlayTrackDrag?.pageId === page.pageId ? overlayTrackDrag : null}
                    />
                  )}
                  {!timingMoveSource && rangeRects.map((rect, index) => (
                    <SheetRangeFillCue
                      key={`${index}-${rect.x}-${rect.y}`}
                      rect={rect}
                      draft={Boolean(draftRange)}
                    />
                  ))}
                  {!timingMoveSource && rangeBoundaryRects.map((rect, index) => (
                    <SheetRangeBoundaryCue
                      key={`boundary-${index}-${rect.x}-${rect.y}`}
                      rect={rect}
                      draft={Boolean(draftRange)}
                      surface={selectionSurface}
                    />
                  ))}
                  {showInputContent && (
                    <SoundCueLayer
                      cues={soundCues}
                      layouts={soundCueLayoutsByPage.get(page.pageId) ?? []}
                      template={props.template}
                      page={page}
                      pages={sheetRenderModelContext.pages}
                      paperTracks={templateTrackNames}
                      timelineLanes={timelineLanes}
                      layoutOverrides={props.project.sheetView.layoutOverrides}
                      pageSize={sheetPageSize}
                      surface={selectionSurface}
                      selectedCueId={props.selectedSoundCueId}
                      touchInteractive={props.touchInputActive && props.editMode === 'new'}
                      onPointerDown={handleSoundCuePointerDown}
                      onPointerMove={handleSoundCuePointerMove}
                      onPointerUp={event => finishSoundCuePointer(event)}
                      onPointerCancel={event => finishSoundCuePointer(event, true)}
                      onDoubleClick={handleSoundCueDoubleClick}
                      onPointerEnter={handleSoundCuePointerEnter}
                      onPointerLeave={handleSoundCuePointerLeave}
                    />
                  )}
                  {showInputContent && (
                    <CameraCueLayer
                      cues={cameraCues}
                      template={props.template}
                      page={page}
                      paperTracks={templateTrackNames}
                      timelineLanes={timelineLanes}
                      layoutOverrides={props.project.sheetView.layoutOverrides}
                      pageSize={sheetPageSize}
                      surface={selectionSurface}
                      selectedCueId={props.selectedCameraCueId}
                      draggingCueId={cameraCueDrag?.origin.cueId ?? null}
                      touchInteractive={props.touchInputActive && props.editMode === 'new'}
                      onPointerDown={handleCameraCuePointerDown}
                      onPointerMove={handleCameraCuePointerMove}
                      onPointerUp={event => finishCameraCuePointer(event)}
                      onPointerCancel={event => finishCameraCuePointer(event, true)}
                      onDoubleClick={handleCameraCueDoubleClick}
                      onPointerEnter={handleCameraCuePointerEnter}
                      onPointerLeave={handleCameraCuePointerLeave}
                    />
                  )}
                  {calibrationDebugOverlay && (
                    <AutoCalibrationGuideOverlay
                      overlay={calibrationDebugOverlay}
                      imageSettings={pageImage.settings}
                    />
                  )}
                  {isCalibrating && (
                    <CalibrationQuadEditor
                      points={calibrationPoints}
                      imageSettings={pageImage.settings}
                      metrics={calibrationMetrics}
                      onHandlePointerDown={(event, index, kind) => handleCalibrationHandlePointerDown(event, page, pageImage.settings, index, kind)}
                    />
                  )}
                  {showInputContent && bands.length>0 && <svg className="sheetTransientOverlay" aria-label="修正素材の露出区間" viewBox="0 0 1 1" preserveAspectRatio="none" style={{pointerEvents:'none'}}>
                    {bands.filter(b=>b.frameStart<=page.frameEnd && b.frameEnd>=page.frameStart).flatMap((b,i)=>{
                      const track=overlayTracks.find(t=>t.paperTrack===b.paperTrack && (t.viewPlacement?.sheetRole ?? 'action')===b.role)
                      const flows=[...new Set(props.template.regions.filter(r=>isTimelineProjectingSheetTemplateGridRegion(r)&&r.grid.role===b.role).map(r=>r.flowGroupId??r.regionId))]
                      const rects=track ? overlayRangeRectsForPage(props.template,props.project,track,b.frameStart,b.frameEnd,page) : flows.flatMap(flowGroupId=>rangeRectsForPage(props.template,{...b,paperTracks:[b.paperTrack],columnId:b.paperTrack,flowGroupId},page,{paperTracks:templateTrackNames,timelineLanes,durationFrames:page.frameEnd-page.frameStart+1,frameOrigin:isContinuousCanvas?page.frameStart:props.template.defaults.frameOrigin,layoutOverrides:props.project.sheetView.layoutOverrides}))
                      return rects.map((r,j)=>r && <rect key={i+'-'+j} data-process={b.name} x={r.x+r.w*(.78+.20*b.index/b.count)} y={r.y} width={r.w*.20/b.count} height={r.h} fill={'hsl('+((b.index*131+169)%360)+' 55% 40%)'} opacity={b.visible ? 0.85 : 0.35}/>)
                    })}</svg>}
                  {showInputContent && processDifferences.length > 0 && <svg className="sheetTransientOverlay" data-testid="process-difference-overlay" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true" style={{ pointerEvents: 'none' }}>
                    {processDifferences.filter(item => item.frameEnd >= page.frameStart && item.frameStart <= page.frameEnd).flatMap(item => {
                      const track = overlayTracks.find(track => track.paperTrack === item.paperTrack)
                      const flows = [...new Set(props.template.regions.filter(region => isTimelineProjectingSheetTemplateGridRegion(region) && region.grid.role === item.role).map(region => region.flowGroupId ?? region.regionId))]
                      const rects = track
                        ? overlayRangeRectsForPage(props.template, props.project, track, item.frameStart, item.frameEnd, page)
                        : flows.flatMap(flowGroupId => rangeRectsForPage(props.template, { ...item, paperTracks: [item.paperTrack], columnId: item.paperTrack, flowGroupId }, page, { paperTracks: templateTrackNames, timelineLanes, durationFrames: page.frameEnd - page.frameStart + 1, frameOrigin: isContinuousCanvas ? page.frameStart : props.template.defaults.frameOrigin, layoutOverrides: props.project.sheetView.layoutOverrides }))
                      return rects.map((rect, index) => rect && <rect key={`${item.role}:${item.paperTrack}:${item.frameStart}:${index}`} x={rect.x} y={rect.y} width={rect.w} height={rect.h} fill="#e8ae3030" stroke="#b7781e" strokeWidth="1" strokeDasharray="3 2" vectorEffect="non-scaling-stroke" />)
                    })}
                  </svg>}
                  {showInputContent && props.showBaseProcessReference && props.project.logicalSheet.processTimings && <SheetProcessReferenceLayer project={props.project} template={props.template} page={page} />}
                  {showInputContent && <PaperCellCarryLayer context={sheetRenderModelContext} page={page} activeOverlayPaperTrack={activeOverlayPaperTrack} />}
                  {showInputContent && <SheetTimingEventLayer
                    project={props.project} geometry={sheetRenderModelContext.geometry} page={page}
                    items={eventRects} references={referenceOnlyItemsByPage.get(page.pageId) ?? EMPTY_REFERENCE_ITEMS}
                    width={sheetPageWidth} height={sheetPageHeight}
                    pending={pendingTimelineEventDrag?.sourceHit} ready={pendingTimelineEventDrag?.ready}
                    onPointerDown={handleTimelineEventPointerDown} onPointerMove={handleTimelineEventPointerMove}
                    onPointerUp={handleTimelineEventPointerUp} onPointerCancel={handleTimelineEventPointerCancel} />}
                  {!isCalibrating && (
                    <StackGuideSvgLayer
                      project={props.project}
                      template={props.template}
                      page={page}
                      dropPreview={stackGuideDropPreview?.pageId === page.pageId ? stackGuideDropPreview : null}
                      onUpdateLabel={props.onUpdateStackGuideLabel}
                      onPreviewPlacement={(labelId, clientX, clientY) => {
                        updateStackGuideDropPreview(labelId, clientX, clientY)
                      }}
                      onClearPreview={() => setStackGuideDropPreview(null)}
                    />
                  )}
                  {!isCalibrating && props.showAnnotations && (
                    <TimelineMemoLayer
                      memos={timelineMemoItems}
                      template={props.template}
                      page={page}
                      paperTracks={templateTrackNames}
                      timelineLanes={timelineLanes}
                      layoutOverrides={props.project.sheetView.layoutOverrides}
                      pageSize={sheetPageSize}
                      surface={selectionSurface}
                      selectedMemoId={props.selectedTimelineMemoId}
                      editMode={props.editMode}
                      penColor={props.penColor}
                      penWidth={props.penWidth}
                      eraserWidth={props.eraserWidth}
                      textFontSizePx={props.textFontSizePx}
                      writingMode={props.memoWritingMode}
                      zoom={props.zoom}
                      editorHost={editorHost}
                      onAppendStroke={props.onAppendTimelineMemoStroke}
                      onEraseStroke={props.onEraseTimelineMemoStroke}
                      onUpsertText={props.onUpsertTimelineMemoText}
                      onUpdatePlacement={props.onUpdateTimelineMemoPlacement}
                    />
                  )}
                </svg>
                <svg className="sheetTransientOverlay" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
                  {props.actionCellTransferGhost && <SheetActionCellTransferGhost project={props.actionCellTransferGhost}
                    context={sheetRenderModelContext} page={page} activeOverlayPaperTrack={activeOverlayPaperTrack} />}
                  {selectedRect && props.timingDraftActive && (
                    <g className="timingDraftOverlay" aria-label={`入力中: ${props.timingDraftValue}`}>
                      <rect className="timingDraftRect" x={selectedRect.x} y={selectedRect.y} width={selectedRect.w} height={selectedRect.h} />
                      {props.timingDraftValue && (
                        <SheetSvgText
                          className="timingDraftText"
                          x={selectedRect.x + selectedRect.w / 2}
                          y={selectedRect.y + selectedRect.h / 2}
                          textAnchor="middle"
                          dominantBaseline="central"
                          alignmentBaseline="central"
                          fontSizePx={clampTextFontSizePx(props.textFontSizePx)}
                          pageSize={sheetPageSize}
                        >
                          {props.timingDraftValue}
                        </SheetSvgText>
                      )}
                    </g>
                  )}
                  {selectedRect && !timingMoveSource && <SelectedCellCue rect={selectedRect} surface={selectionSurface} />}
                  {dropTargetRect && dropTargetPreview && (
                    <SheetDropTargetCue rect={dropTargetRect} surface={selectionSurface} validity={dropTargetPreview.validity} />
                  )}
                  {showInputContent && timingMoveSource && timingMovePlan && <SheetTimingDragPreview
                    context={sheetRenderModelContext} page={page} source={timingMoveSource} plan={timingMovePlan}
                    activeOverlayPaperTrack={activeOverlayPaperTrack} width={sheetPageWidth} height={sheetPageHeight} />}
                </svg>
                {selectedRect && props.timingStopLabel && (
                  <span className="timingInputBoundary" role="status"
                    style={{ left: `${(selectedRect.x + selectedRect.w / 2) * 100}%`, top: `${selectedRect.y * 100}%` }}>
                    {props.timingStopLabel}
                  </span>
                )}
                <SheetPlayheadOverlay store={props.audioPlayheadStore} frame={props.audioPlayheadFrame} cutId={props.activeCutId}
                  layout={playheadLayout} page={page} continuous={isContinuousCanvas} />
                {strokeRenderItems.length > 0 && (
                  <CommittedAnnotationCanvas
                    width={sheetPageWidth}
                    height={sheetPageHeight}
                    strokes={strokeRenderItems}
                  />
                )}
                {!isCalibrating && textAnnotations.length > 0 && (
                  <AnnotationTextLayer
                    annotations={textAnnotations}
                    selectedAnnotationId={props.selectedTextAnnotationId}
                    editingAnnotationId={props.editingTextAnnotationId}
                    inputBlocked={semanticHotspotsBlocked && interactionOwner !== 'page-text-editor'}
                    pageSize={sheetPageSize}
                    zoom={zoom}
                    onSelect={props.onSelectTextAnnotation}
                    onEdit={props.onEditTextAnnotation}
                    onUpdate={props.onUpdateTextAnnotation}
                    onCommit={props.onCommitTextAnnotation}
                    onCancel={props.onCancelTextAnnotation}
                  />
                )}
                {!isCalibrating && (
                  <SheetMetadataEditor
                    context={sheetRenderModelContext}
                    project={props.project}
                    template={props.template}
                    page={page}
                    pageWidth={sheetPageWidth}
                    pageHeight={sheetPageHeight}
                    displayDurationFrames={displayDurationFrames}
                    paperTracks={templateTrackNames}
                    interactionBlocked={semanticHotspotsBlocked}
                    selectedAnnotationTarget={props.pageAnnotationTarget.kind === 'template-region'
                      && props.pageAnnotationTarget.pageId === page.pageId
                      && props.pageAnnotationTarget.regionId
                      ? { regionId: props.pageAnnotationTarget.regionId, targetId: props.pageAnnotationTarget.targetId }
                      : null}
                    onMetadataChange={props.onMetadataChange}
                    onDurationChange={props.onDurationChange}
                    onFormFieldChange={props.onFormFieldChange}
                    onAnnotationRegionSelect={props.onSelectTemplateRegionAnnotationTarget}
                  />
                )}
                {!isCalibrating && pageAnnotationCaptureActive && (
                  <PageAnnotationInputSurface
                    page={page}
                    editMode={props.editMode}
                    width={sheetPageWidth}
                    height={sheetPageHeight}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onCancelOtherInteractions={() => {
                      setDraftRange(null)
                      setTimelineEventDrag(null)
                      props.onStatusHint('sheet-drag', null)
                      clearHover()
                    }}
                    onPointerLeave={clearHover}
                    onAnnotation={props.onAnnotation}
                    onEraseAnnotation={props.onEraseAnnotation}
                  />
                )}
                {props.editMode === 'text' && pageAnnotationCaptureActive && !props.editingTextAnnotationId && textCursorBadge?.pageId === page.pageId && (
                  <div
                    className="textCursorBadge"
                    style={{ left: `${textCursorBadge.x}px`, top: `${textCursorBadge.y}px` }}
                    aria-hidden="true"
                  >
                    T+
                  </div>
                )}
                {!isCalibrating && (
                    <StackGuideOverlay
                      project={props.project}
                      template={props.template}
                      page={page}
                      pageWidth={sheetPageWidth}
                      pageHeight={sheetPageHeight}
                      insertRequest={stackGuideInsertRequest?.pageId === page.pageId ? stackGuideInsertRequest : null}
                      insertTool={page.pageIndex === props.activePageIndex ? props.stackGuideInsertTool : null}
                      dropPreview={stackGuideDropPreview?.pageId === page.pageId ? stackGuideDropPreview : null}
                      onInsertRequestConsumed={() => setStackGuideInsertRequest(null)}
                      onInsertToolConsumed={props.onStackGuideInsertToolConsumed}
                      onCreate={props.onCreateStackGuideLabel}
                      onCreateOverlayPaperTrack={openAddOverlayPaperTrackEditor}
                      onUpdateLabel={props.onUpdateStackGuideLabel}
                      onPreviewPlacement={(labelId, clientX, clientY) => {
                        updateStackGuideDropPreview(labelId, clientX, clientY)
                      }}
                      onClearPreview={() => setStackGuideDropPreview(null)}
                    />
                )}
                {!isCalibrating && timelineLaneInsertRequest?.pageId === page.pageId && (
                  <TimelineLaneInsertionOverlay project={props.project} template={props.template} request={timelineLaneInsertRequest}
                    onAdd={props.onAddTimelineLane} onCancel={() => {
                      setTimelineLaneInsertRequest(null)
                      viewportRef.current?.focus({ preventScroll: true })
                    }} />
                )}
                {!isCalibrating && overlayTracks.length > 0 && (
                  <OverlayPaperTrackInteractionLayer
                    project={props.project}
                    template={props.template}
                    page={page}
                    context={sheetRenderModelContext}
                    pageWidth={sheetPageWidth}
                    pageHeight={sheetPageHeight}
                    activePaperTrack={activeOverlayPaperTrack}
                    drag={overlayTrackDrag}
                    onActivePaperTrackChange={nextTrack => {
                      setActiveOverlayPaperTrack(nextTrack)
                      if (!nextTrack || props.selectedHit?.paperTrack !== nextTrack) props.onClearSelection()
                    }}
                    onOpenPaperTrackMenu={(track, position) => openOverlayPaperTrackMenu(track, position)}
                    onDragChange={setOverlayTrackDrag}
                    onStatusHint={props.onStatusHint}
                    onUpdatePaperTrack={props.onUpdatePaperTrack}
                  />
                )}
                {hoverRect && !timelineEventDrag && <HoverCellOverlay rect={hoverRect} />}
                </SheetRenderWindowContext.Provider>}
              </SheetPageSurface>
            </figure>
          )
        })}
      </div>
      {hoveredSoundCue && soundCueHoverStyle && !soundCueDrag && (
        <div className="soundCueHoverCard" style={soundCueHoverStyle} role="tooltip">
          <strong>{hoveredSoundCue.label || hoveredSoundCue.text || 'SOUND'}</strong>
          <span>{hoveredSoundCue.frameStart}–{hoveredSoundCue.frameEnd}F</span>
          {hoveredSoundCue.label && hoveredSoundCue.text && <p>{hoveredSoundCue.text}</p>}
        </div>
      )}
      {hoveredCameraCue && cameraCueHoverStyle && !cameraCueDrag && (
        <div className="soundCueHoverCard" style={cameraCueHoverStyle} role="tooltip">
          <strong>{hoveredCameraCue.label}</strong>
          <span>{hoveredCameraCue.frameStart}–{hoveredCameraCue.frameEnd}F / {hoveredCameraCue.camera?.shape ?? 'range'}</span>
          {hoveredCameraPoints.length > 0 && <span>{hoveredCameraPoints.map(point => point.label).join(' → ')}</span>}
        </div>
      )}
      {hoverPreviewPosition && <CellAssetPreview position={hoverPreviewPosition} items={hoverPreviewItems} />}
      {timelineEventDrag && timingMoveSource && timingMovePlan && <TimingDragStatus
        source={timingMoveSource} plan={timingMovePlan} clientX={timelineEventDrag.clientX} clientY={timelineEventDrag.clientY}
        getTargetRect={() => {
          const hit = timelineEventDrag.currentHit, svg = hit?.pageId && sheetSvgRefs.current[hit.pageId]
          const rect = hit && rectForHit(props.project, props.template, hit)
          if (!svg || !rect) return null
          const box = svg.getBoundingClientRect()
          return { left: box.left + rect.x * box.width, right: box.left + (rect.x + rect.w) * box.width,
            top: box.top + rect.y * box.height, bottom: box.top + (rect.y + rect.h) * box.height }
        }} />}
      {contextMenu && hasSheetContextMenuItems && (
        <SheetContextMenu x={contextMenu.x} y={contextMenu.y}>
          {timelineMemoContext && (
            <>
              <div className="sheetContextMenuTitle">メモ</div>
              {contextTimelineMemoIds.flatMap((memoId, index) => {
                const suffix = contextTimelineMemoIds.length > 1 ? ` ${index + 1}` : ''
                return [
                  <button key={`${memoId}:edit`} role="menuitem" onClick={() => runContextMenuAction(() => props.onSelectTimelineMemo(memoId))}>メモ{suffix}を編集</button>,
                  <button key={`${memoId}:delete`} role="menuitem" onClick={() => runContextMenuAction(() => props.onDeleteTimelineMemo(memoId))}>メモ{suffix}を削除</button>,
                ]
              })}
            </>
          )}
          {timelineMemoContext && <div className="sheetContextMenuTitle">背面のシート操作</div>}
          {soundContext ? (
            <>
              <button role="menuitem" disabled={!canCopyContextRange} onClick={() => runContextMenuAction(props.onCopySoundCues)}>{uiText.actions.copyRange}</button>
              <button role="menuitem" disabled={!canCopyContextRange} onClick={() => runContextMenuAction(props.onCutSoundCues)}>{uiText.actions.cutRange}</button>
              <button role="menuitem" disabled={!props.soundCueClipboard} onClick={() => runContextMenuAction(() => props.onPasteSoundCues('overwrite'))}>{uiText.actions.pasteOverwrite}</button>
              <button role="menuitem" disabled={!props.soundCueClipboard} onClick={() => runContextMenuAction(() => props.onPasteSoundCues('insert'))}>{uiText.actions.pasteInsert}</button>
              <button role="menuitem" onClick={() => runContextMenuAction(() => props.selectedSoundCueId
                ? props.onSoundCueEdit(props.selectedSoundCueId)
                : props.rangeSelection?.role === 'sound' ? props.onSoundRangeEdit(props.rangeSelection) : undefined)}>区間を編集</button>
              <button role="menuitem" onClick={() => runContextMenuAction(props.onDeleteSoundCues)}>区間を削除</button>
            </>
          ) : cameraContext ? (
            <>
              <button role="menuitem" disabled={!canCopyContextRange} onClick={() => runContextMenuAction(props.onCopyCameraCues)}>{uiText.actions.copyRange}</button>
              <button role="menuitem" disabled={!canCopyContextRange} onClick={() => runContextMenuAction(props.onCutCameraCues)}>{uiText.actions.cutRange}</button>
              <button role="menuitem" disabled={!props.cameraCueClipboard} onClick={() => runContextMenuAction(() => props.onPasteCameraCues('overwrite'))}>{uiText.actions.pasteOverwrite}</button>
              <button role="menuitem" disabled={!props.cameraCueClipboard} onClick={() => runContextMenuAction(() => props.onPasteCameraCues('insert'))}>{uiText.actions.pasteInsert}</button>
              <button role="menuitem" onClick={() => runContextMenuAction(() => props.selectedCameraCueId
                ? props.onCameraCueEdit(props.selectedCameraCueId)
                : props.rangeSelection?.role === 'camera' ? props.onCameraRangeEdit(props.rangeSelection) : undefined)}>撮影指示を編集</button>
              <button role="menuitem" onClick={() => runContextMenuAction(props.onDeleteCameraCues)}>撮影指示を削除</button>
            </>
          ) : (
            <>
              <button role="menuitem" disabled={!canCopyContextRange} onClick={() => runContextMenuAction(props.onCopyRange)}>{uiText.actions.copyRange}</button>
              <button role="menuitem" disabled={!canCopyContextRange} onClick={() => runContextMenuAction(props.onCutRange)}>{uiText.actions.cutRange}</button>
              <button role="menuitem" disabled={!canCopyContextRange} onClick={() => runContextMenuAction(props.onCutRangeRipple)}>{uiText.actions.cutRangeRipple}</button>
              <button role="menuitem" disabled={!canPasteContextOverwrite} onClick={() => runContextMenuAction(() => props.onPasteTiming('overwrite'))}>{uiText.actions.pasteOverwrite}</button>
              <SheetContextSubmenu label="貼り付け方法">
                <button role="menuitem" disabled={!canPasteContextOverwrite} onClick={() => runContextMenuAction(() => props.onPasteTiming('overwrite', 'notation'))}>{uiText.actions.pasteNotation}</button>
                <button role="menuitem" disabled={!canPasteContextOverwrite} onClick={() => runContextMenuAction(() => props.onPasteTiming('overwrite', 'with-bindings'))}>{uiText.actions.pasteWithBindings}</button>
                <button role="menuitem" disabled={!canPasteContextInsert} onClick={() => runContextMenuAction(() => props.onPasteTiming('insert'))}>{uiText.actions.pasteInsert}</button>
                <button role="menuitem" disabled={!canPasteContextRepeatRange} onClick={() => runContextMenuAction(() => props.onPasteTiming('repeat-range'))}>{uiText.actions.repeatPaste}</button>
                <button role="menuitem" disabled={!canPasteContextRepeatToEnd} onClick={() => runContextMenuAction(() => props.onPasteTiming('repeat-to-end'))}>{uiText.actions.repeatPasteToEnd}</button>
              </SheetContextSubmenu>
              <SheetContextSubmenu label="記号を入力">
                <button role="menuitem" onClick={() => runContextMenuAction(() => props.onSetNullAtHit(contextMenu.hit as SheetHit))}>{uiText.actions.setNullCell}</button>
                <button role="menuitem" onClick={() => runContextMenuAction(() => props.onSetTimingSpecialAtHit(contextMenu.hit as SheetHit, 'inbetween'))}>{uiText.actions.setInbetween}</button>
                <button role="menuitem" onClick={() => runContextMenuAction(() => props.onSetTimingSpecialAtHit(contextMenu.hit as SheetHit, 'reverse'))}>{uiText.actions.setReverseSheet}</button>
              </SheetContextSubmenu>
              <SheetContextSubmenu label="囲み">
                <button role="menuitem" disabled={!canEncloseEntries} onClick={() => runContextMenuAction(() => props.onSetTimingReferenceAtHit(contextMenu.hit as SheetHit, 'circle'))}>○で囲む</button>
                <button role="menuitem" disabled={!canEncloseEntries} onClick={() => runContextMenuAction(() => props.onSetTimingReferenceAtHit(contextMenu.hit as SheetHit, 'triangle'))}>△で囲む</button>
                <button role="menuitem" disabled={!canClearEnclosures} onClick={() => runContextMenuAction(() => props.onSetTimingReferenceAtHit(contextMenu.hit as SheetHit, false))}>囲みを解除</button>
                <button role="menuitemcheckbox" aria-checked={Boolean(props.timingInputCircles?.[contextMenu.hit?.role === 'action' ? 'action' : 'cell'])}
                onClick={() => runContextMenuAction(() => props.onToggleTimingInputCircle?.(contextMenu.hit as SheetHit))}>
                {props.timingInputCircles?.[contextMenu.hit?.role === 'action' ? 'action' : 'cell'] ? '✓ ' : ''}記入時に○を付ける</button>
              </SheetContextSubmenu>
              <button role="menuitem" title={transferMenuTitle} onClick={() => runContextMenuAction(() => props.onOpenActionCellTransfer?.(contextMenu.transferTracks))}>{transferMenuLabel}</button>
              <button role="menuitem" onClick={() => runContextMenuAction(() => props.onDeleteEventAtHit(contextMenu.hit as SheetHit))}>{uiText.actions.deleteEvent}</button>
            </>
          )}
          {!timelineMemoContext && contextMenu.hit && (
            <>
              <div className="sheetContextMenuTitle">メモ</div>
              <button role="menuitem" onClick={() => runContextMenuAction(() => props.onCreateTimelineMemo(contextMenu.hit as SheetHit))}>メモを追加</button>
            </>
          )}
          {frameOperationContext && (
            <>
              <div className="sheetContextMenuTitle">{uiText.frameOperation.title}</div>
              <button role="menuitem" onClick={() => runContextMenuAction(() => props.onOpenFrameOperation('insert', contextMenu.hit as SheetHit))}>{uiText.frameOperation.insert}</button>
              <button role="menuitem" onClick={() => runContextMenuAction(() => props.onOpenFrameOperation('delete', contextMenu.hit as SheetHit))}>{uiText.frameOperation.delete}</button>
            </>
          )}
          {contextProcessMove && contextProcessMoveOptions.length > 0 && (
            <>
              <div className="sheetContextMenuTitle">{uiText.processMove.title}</div>
              {contextProcessMoveOptions.map(({ layer, existingTargetBinding }) => (
                <button
                  key={layer.layerId}
                  role="menuitem"
                  onClick={() => runContextMenuAction(() => props.onMoveKeyBindingProcess(contextProcessMove.binding.keyId, contextProcessMove.binding.slotId, layer.layerId))}
                >
                  {existingTargetBinding ? uiText.processMove.moveToOccupied(layer.label) : uiText.processMove.moveTo(layer.label)}
                </button>
              ))}
            </>
          )}
          {columnAddItems}
        </SheetContextMenu>
      )}
      {paperTrackHeaderMenu && (
        <SheetContextMenu x={paperTrackHeaderMenu.x} y={paperTrackHeaderMenu.y} className="paperTrackHeaderContextMenu">
          <button
            role="menuitem"
            onClick={() => runPaperTrackHeaderMenuAction(() => selectPaperTrackColumn(paperTrackHeaderMenu.hit))}
          >
            {uiText.actions.selectPaperTrackColumn}
          </button>
          <button
            role="menuitem"
            onClick={() => runPaperTrackHeaderMenuAction(() => openPaperTrackRenameEditor(paperTrackHeaderMenu.hit.paperTrack ?? '', {
              x: paperTrackHeaderMenu.x,
              y: paperTrackHeaderMenu.y,
              sheetRole: paperTrackHeaderMenu.sheetRole,
              snapIndex: paperTrackHeaderMenu.snapIndex,
            }))}
          >
            {uiText.actions.renamePaperTrack}
          </button>
          {paperTrackHeaderMenu.hit.paperTrack && <button role="menuitem" className="deletePaperTrackAction" title={uiText.actions.deletePaperTrack(paperTrackHeaderMenu.hit.paperTrack)}
            onClick={() => runPaperTrackHeaderMenuAction(() => props.onDeletePaperTrack(paperTrackHeaderMenu.hit.paperTrack!))}>
            {uiText.actions.deletePaperTrack(paperTrackHeaderMenu.hit.paperTrack)}
          </button>}
          <SheetContextSubmenu label={uiText.actions.copyAeKeyframeDataMenu} disabled={!paperTrackHeaderMenu.hit.paperTrack}>
            <button type="button" role="menuitem" onClick={() => runPaperTrackHeaderMenuAction(() => props.onCopyAeKeyframeData(paperTrackHeaderMenu.hit.paperTrack ?? '', paperTrackHeaderMenu.sheetRole))}>{uiText.actions.copyAeKeyframeDataJapanese}</button>
            <button type="button" role="menuitem" onClick={() => runPaperTrackHeaderMenuAction(() => props.onCopyAeKeyframeData(paperTrackHeaderMenu.hit.paperTrack ?? '', paperTrackHeaderMenu.sheetRole, 'en'))}>{uiText.actions.copyAeKeyframeDataEnglish}</button>
          </SheetContextSubmenu>
          <button role="menuitem" title={transferMenuTitle} onClick={() => runPaperTrackHeaderMenuAction(() => props.onOpenActionCellTransfer?.(
            props.rangeSelection && isPointEventRangeForUi(props.rangeSelection) ? rangePaperTracks(props.rangeSelection) : [paperTrackHeaderMenu.hit.paperTrack!],
          ))}>{transferMenuLabel}</button>
          {columnAddItems}
        </SheetContextMenu>
      )}
      {overlayPaperTrackMenu && overlayPaperTrackMenuTrack && (
        <SheetContextMenu x={overlayPaperTrackMenu.x} y={overlayPaperTrackMenu.y}>
          <button
            role="menuitem"
            onClick={() => runOverlayPaperTrackMenuAction(() => openOverlayPaperTrackEditor(overlayPaperTrackMenuTrack, {
              x: overlayPaperTrackMenu.x,
              y: overlayPaperTrackMenu.y,
            }))}
          >
            {uiText.actions.renamePaperTrack}
          </button>
          <button
            role="menuitem"
            className="deletePaperTrackAction" title={uiText.actions.deletePaperTrack(overlayPaperTrackMenu.paperTrack)}
            onClick={() => runOverlayPaperTrackMenuAction(() => props.onDeletePaperTrack(overlayPaperTrackMenu.paperTrack))}
          >
            {uiText.actions.deletePaperTrack(overlayPaperTrackMenu.paperTrack)}
          </button>
          {columnAddItems}
        </SheetContextMenu>
      )}
      {stackGuideHeaderMenu && (
        <SheetContextMenu x={stackGuideHeaderMenu.x} y={stackGuideHeaderMenu.y} label={uiText.stackGuides.insertMenuLabel}>
          {columnAddItems}
        </SheetContextMenu>
      )}
      {timedRangeLaneHeaderMenu && (
        <SheetContextMenu x={timedRangeLaneHeaderMenu.x} y={timedRangeLaneHeaderMenu.y}
          label={`${sheetColumnRoleLabel(props.template, timedRangeLaneHeaderMenu.role, columnMenuContext?.regionId)}列の操作`}>
          {!timedRangeLaneHeaderMenu.sectionHeader && <>
            <div className="sheetContextMenuTitle">{timedRangeLaneHeaderMenu.label}</div>
            <button role="menuitem" onClick={() => runTimedRangeLaneHeaderMenuAction(() => openTimelineLaneEditor(timedRangeLaneHeaderMenu, 'rename'))}>列名を変更</button>
            <button role="menuitem" disabled={(timelineLanes[timedRangeLaneHeaderMenu.role]?.length ?? 0) <= 1}
              onClick={() => runTimedRangeLaneHeaderMenuAction(() => props.onDeleteTimelineLane(timedRangeLaneHeaderMenu.role, timedRangeLaneHeaderMenu.laneId))}>列を削除</button>
          </>}
          {columnAddItems}
        </SheetContextMenu>
      )}
      {paperTrackEditor && (
        <PaperTrackEditorPopover
          state={paperTrackEditor}
          paperTracks={props.project.logicalSheet.paperTracks}
          onSubmit={submitPaperTrackEditor}
          onCancel={() => setPaperTrackEditor(null)}
        />
      )}
      {timelineLaneEditor && (
        <TimelineLaneEditorPopover
          state={timelineLaneEditor}
          roleLabel={sheetColumnRoleLabel(props.template, timelineLaneEditor.role)}
          onSubmit={submitTimelineLaneEditor}
          onCancel={() => setTimelineLaneEditor(null)}
        />
      )}
    </div>
  )
}
