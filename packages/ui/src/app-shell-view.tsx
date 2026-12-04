import { useEffect, useMemo, useRef, useState } from 'react'
import { RemapWorkspaceBar } from './RemapWorkspaceBar'
import { DocumentFileButton } from './DocumentFileButton'
import { baseTimingProject } from '@xsheet-remap/core'
import { clearAnnotations, clearAnnotationsForPage, getSheetViewLayout, sheetTemplatePresets, timelineLanesForLayout, updateLogicalSheetSettings, updateSheetFormField, updateSheetViewState } from '@xsheet-remap/core';
import { XSR_PROJECT_FILE_ACCEPT } from '@xsheet-remap/adapters';
import { APP_VERSION } from './appVersion';
import { uiText } from './i18n';
import { LevelCorrectionDialog } from './LevelCorrectionDialog';
import { roundForInput } from './sheetImages';
import { sheetRoleForHit, sheetRoleLabel } from './sheetInteraction';
import { Tooltip, TooltipTarget } from './Tooltip';
import { CalibrationLoupeDialog } from './sheetCalibrationLoupe';
import { ActionMenu, IconButton, ScrubbableNumberInput } from './AppControls';
import { TemplateWorkspace, type TemplateWorkspaceDraftState } from './TemplateWorkspace';
import type { TemplateHistoryControls } from './useTemplateDraftHistory'
import { AssetDropProcessMenu } from './app-sheet-layers';
import { FrameOperationDialog, SheetImageExportDialog } from './app-registered-cells';
import { ActionCellTransferPreview } from './ActionCellTransferPreview'
import { AppNavigationMenu, CutMetadataActionMenu, HelpIcon, PaperSheetIcon, RedoIcon, UndoIcon } from './app-navigation';
import { SheetPanel } from './app-sheet-panel';
import { RemapHelpDialog } from './RemapHelpDialog'
import type { AppController } from './app-shell-controller'
import { TimingExportDialog } from './TimingExportDialog'
import { ClipExportDialog } from './ClipExportDialog'
import { ClipImportDialog } from './ClipImportDialog'
import { ClipCorrespondenceDialog } from './ClipCorrespondenceDialog'
import { SheetImageRecoveryDialog } from './SheetImageRecoveryDialog'
import { ClipImageDropDialog } from './ClipImageDropDialog'
import { ProjectPathWarningDialog } from './ProjectPathWarningDialog'
import { SoundCueDialog } from './SoundCueDialog'
import { CameraCueDialog } from './CameraCueDialog'
import { PaperTranscriptionDialog } from './PaperTranscriptionDialog'
import { XdtsImportDialog } from './XdtsImportDialog'
import { DialogueAudioTimeline } from './DialogueAudioTimeline'
import { dialogueAudioCutStateFromProject } from './dialogueAudioProject'
import { correctedSheetImageExportPlan, type CorrectedSheetImageExportFormat } from './correctedSheetImageExport'
import { PaperSheetAssignmentEditor } from './PaperSheetAssignmentEditor'
import type { DialogueAudioTrackExportFormat } from './dialogueAudioExport'

export function AppShellView({ controller }: { controller: AppController }) {
  const {
    workMode, handleWorkModeChange, newImageProcessId, handleNewImageProcessChange, baseProcessId, handleBaseProcessChange, pendingClipImageDrop, setPendingClipImageDrop, applyClipImageDrop, clipDropContext,
    appKind, collapseEditorSheetPanes, appProfile, history, paperSheetInputRef, project, projectInputRef, initialDirectory, handleOpenProject, handleOpenClip, handleDocumentDrop,
    template, runtimeSourceImageUrls, autoCalibrationRunning,
    autoCalibrationMessage, autoCalibrationOverlay, calibrationLoupeOpen, panel, editMode, setEditMode,
    zoom, setZoom, zoomMode, showTemplate, setShowTemplate, showTemplateGuides, setShowTemplateGuides,
    showTemplateLabels, setShowTemplateLabels, showInputContent, setShowInputContent,
    showAnnotations, setShowAnnotations, penColor, setPenColor, penWidth,
    setPenWidth, eraserWidth, setEraserWidth, memoWritingMode, setMemoWritingMode,
    selection, rangeSelection, selectedSoundCueId, selectedSoundCue, selectedCameraCueId, selectedCameraCue, valueDraft, valueDraftActive, timingStopLabel, sheetScrollRequest, timingClipboard,
    audioPlayheadFrame, audioPlayheadStore, soundCueNavigationRequest, dialogueAudioSelection,
    soundCueClipboard, soundCueDialog, setSoundCueDialog, soundLabelHistory,
    cameraCueClipboard, cameraCueDialog, setCameraCueDialog, cameraInstructionHistory, cameraPointLabelHistory, exportProfileId, sheetImageExportDraft,
    setSheetImageExportDraft, sheetLevelCorrectionDialogOpen, setSheetLevelCorrectionDialogOpen, appHelpDialogOpen, setAppHelpDialogOpen, timingExportDialog,
    setTimingExportDialog, exportOperationNotice, setExportOperationNotice, xdtsImportDialog, setXdtsImportDialog, clipImportFile, setClipImportFile, handleLoadClip, handleImportClip, frameOperationDialog, setFrameOperationDialog, assetDropMenu, setAssetDropMenu,
    projectDocumentSnapshot, projectCuts, sheetRevisions, activeSheetRevision, referenceProject, timingExportPlan, timingExportIssues, sheetPages, clampedActivePageIndex,
    activePage, activePageImage, activeCorrectionLayerId, activeCorrectionLayer, materialAssets,
    issueErrorCount, issueWarningCount, activeCalibrationPoints, activeCalibrationPointsKey, selectedKeySummary,
    selectedFrameSummary, selectedTextAnnotation, editingTextAnnotation, activeTextFontSizePx, activeMemoTextFontSizePx, hasSelectedTextTarget, isTextFontSizeDisabled,
    setStatusHint, switchPanel, activeStatusHint, statusSelectionText, statusHintText, runProjectCommand, handleClipCorrespondence, handleApplyPaperTranscription,
    recordDropDiagnostic, setActivePageIndex, updateTiming, updateTimingExportRole, updateTimingExportOptions, updateXdtsImportDialog, handleRangeSelect,
    handleCellClick, handleCellSelect, handleSetNullAtHit, handleSetTimingSpecialAtHit, handleSetTimingReferenceAtHit, handleDeleteEventAtHit, handleTimingCharacterInput, handleTimingInputBackspace, handleTimingInputCommit, handleTimingInputMove, handleKeySelect, handleStackGuideSelect,
    timingInputCircles, handleToggleTimingInputCircle, actionCellTransferPlan, actionCellTransferGhost, setActionCellTransferPlan, handleOpenActionCellTransfer, handleApplyActionCellTransfer,
    handleSoundCueSelect, handleAudioPlayheadChange, handleDialogueAudioSelectionChange, handleDialogueAudioFocus, openSoundCueEditor, openSoundCueEditorForRange, submitSoundCueDialog, handleTransformSoundCue, openSoundCueEditorForAudioCandidate, handleAutoCreateDialogueRegions,
    handleCameraCueSelect, openCameraCueEditor, openCameraCueEditorForRange, submitCameraCueDialog, handleTransformCameraCue,
    handleActiveCorrectionLayerChange, handleClearSelection, startCalibrationWithLoupe, closeCalibrationLoupe, handleDeleteEvent, handleDeleteCspCard,
    copySelectedTimingRange, pasteTimingClipboard, copySelectedSoundCueRange, pasteSelectedSoundCueRange,
    copySelectedCameraCueRange, pasteSelectedCameraCueRange, openFrameOperationDialog, applyFrameOperation, handleSheetSourceFiles, openPaperSheetFilePicker,
    handleAssetSheetSources, handleAssignSheetSource, handleRemoveSheetSource, updateActivePageAlignment, activePageLevelCorrectionSettings, updateActivePageLevelCorrection, toggleActivePageLevelCorrection,
    updatePageCalibrationPoints, startSheetImageWarp, disableSheetImageWarp, applySheetImageWarp, autoDetectSheetImageWarp, handleAssetFiles,
    handleClipImageFiles, handleAssignClipLayer, handleAssetNativePaths, handleAssetRootCandidates, handleAssignAsset, handleAssignRegisteredCell,
    handleMoveTimelineEvent, handleApplyNameNormalization, handleAssignAssetToKey, assignAssetToKeySlot, handleUpdateKeyCspCellName, handleUpdateKeySheetLabel, handleCreateUnplacedCspCard, handleRegisterKeyToCspTrack,
    handleMoveKeyBindingProcess, handleReorderCspStackItem, handleReorderProductionStage, handleReorderCorrectionLayer, handleDeleteCorrectionLayer, handleCreateStackGuideLabel, handleUpdateStackGuideLabel, handleDeleteStackGuideLabel, handleUpdateStackGuideRegistration,
    handleAssignAssetToStackGuide, handleAssignAssetsToStackGuide, handleRegisterAssetsToCspTrack, handleRegisterAssetsToNewCspTrack, handleAddOverlayPaperTrack, handleUpdatePaperTrack,
    handleDeletePaperTrack, handleAddTimelineLane, handleUpdateTimelineLane, handleDeleteTimelineLane, handleUpdateCorrectionLayers, handleRenameProductionStage, handleRenameCorrectionLayer, handleLoadProject, handleLoadTemplate, handleImportTemplate, handleLoadXdts, confirmXdtsImport, handleApplyTemplateDraft, handleCreateTemplateDraft,
    handleSaveTemplateJson, handleSaveProjectFile, handleUpdateCutMetadata, handleSwitchProjectCut,
    handleSwitchSheetRevision, handleAddSheetRevision, handleRenameSheetRevision, handleToggleSheetRevisionProtected, handleToggleSheetRevisionSourceReference, handleDeleteSheetRevision,
    handleAddSharedCut, handleDeleteSharedCut, handleDialogueAudioCutStateChange, openTimingExportDialog, confirmTimingExport, handleOpenExportDirectory, handleOpenSheetImageExport, handleSaveSheetImageExport, handleSaveCorrectedSheetImages, handleSaveDialogueAudioTracks, handlePresetSelect,
    canSendToAfterEffects, afterEffectsSending, handleCopyAeKeyframeData,
    handleUndo, handleRedo, handleResetApp, handleAnnotation, handleCreateTimelineMemo, handleCreateTimelineMemoForCue, handleDeleteTimelineMemo, handleUpdateTimelineMemoPlacement, handleAppendTimelineMemoStroke, handleEraseTimelineMemoStroke, handleUpsertTimelineMemoText, handleUpdateTimelineMemoAppearance, handleClearTimelineMemoStrokes, handleTextAnnotation, handleSelectTextAnnotation,
    handleEditTextAnnotation, handleUpdateTextAnnotation, handleCommitTextAnnotation, handleCancelTextAnnotation, handleCommitFocusedTextAnnotationDraft, handleTextFontSizeChange, handleMemoTextFontSizeChange,
    handleEraseAnnotation,
  } = controller

  const dialogueAudioCutState = useMemo(() => dialogueAudioCutStateFromProject(
    project,
    project.logicalSheet.frameOrigin,
    project.logicalSheet.durationFrames,
  ), [project])
  const templateDraftState = useRef<TemplateWorkspaceDraftState | null>(null)
  const [templateDraftForMount, setTemplateDraftForMount] = useState<TemplateWorkspaceDraftState | null>(null)
  const [templateHistoryControls, setTemplateHistoryControls] = useState<TemplateHistoryControls | null>(null)
  const correctedSheetImageExportInFlight = useRef(false)
  const [clipCorrespondenceOpen, setClipCorrespondenceOpen] = useState(false)
  const [imageRecoveryOpen, setImageRecoveryOpen] = useState(() => appKind === 'remap' && window.location.hash === '#scan=1')
  useEffect(() => {
    const onScan = () => { if (appKind === 'remap' && window.location.hash === '#scan=1') setImageRecoveryOpen(true) }
    window.addEventListener('hashchange', onScan)
    return () => window.removeEventListener('hashchange', onScan)
  }, [appKind])
  function closeImageRecovery() {
    setImageRecoveryOpen(false)
    if (window.location.hash === '#scan=1') window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
  }
  const [paperTranscriptionStarted, setPaperTranscriptionStarted] = useState(false)
  const [paperTranscriptionOpen, setPaperTranscriptionOpen] = useState(false)
  const paperTranscriptionScope = `${projectDocumentSnapshot.activeCutId}:${activeSheetRevision.revisionId}`
  const [correctedSheetImageExportSaving, setCorrectedSheetImageExportSaving] = useState<CorrectedSheetImageExportFormat | null>(null)
  const dialogueAudioExportInFlight = useRef(false)
  const [dialogueAudioExportSaving, setDialogueAudioExportSaving] = useState<DialogueAudioTrackExportFormat | null>(null)
  const correctedSheetImagePageCount = useMemo(() => correctedSheetImageExportPlan(project, template).pages.length, [project, template])

  async function saveCorrectedSheetImages(format: CorrectedSheetImageExportFormat) {
    if (correctedSheetImageExportInFlight.current) return
    correctedSheetImageExportInFlight.current = true
    setCorrectedSheetImageExportSaving(format)
    try {
      await handleSaveCorrectedSheetImages(format)
    } finally {
      correctedSheetImageExportInFlight.current = false
      setCorrectedSheetImageExportSaving(null)
    }
  }

  async function saveDialogueAudioTracks(format: DialogueAudioTrackExportFormat) {
    if (dialogueAudioExportInFlight.current) return
    dialogueAudioExportInFlight.current = true
    setDialogueAudioExportSaving(format)
    try {
      await handleSaveDialogueAudioTracks(format)
    } finally {
      dialogueAudioExportInFlight.current = false
      setDialogueAudioExportSaving(null)
    }
  }

  useEffect(() => {
    if (panel !== 'template') setTemplateDraftForMount(templateDraftState.current)
  }, [panel])

  useEffect(() => {
    if (panel === 'template' || !templateDraftForMount?.dirty) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [panel, templateDraftForMount?.dirty])

  const sheetRailExternalActions = panel === 'sheet' ? (
    <>
      <ActionMenu
        label={<PaperSheetIcon />}
        ariaLabel="紙シート"
        tooltipLabel="シート画像の読込・補正"
        className="workspaceRailAction paperSheetRailMenu"
        placement="right-start"
      >
        <div className="paperSheetRailMenuBody" aria-label="紙シート画像の操作">
          <TooltipTarget label={uiText.actions.loadSheetSourceFilesTitle}>
            {tooltipProps => (
              <>
                <button
                  type="button"
                  className="paperSheetLoadButton"
                  onClick={() => void openPaperSheetFilePicker()}
                  {...tooltipProps}
                >
                  {uiText.actions.loadSheetSourceFiles}
                </button>
                <input
                  ref={paperSheetInputRef}
                  className="hiddenFileInput"
                  type="file"
                  aria-label={uiText.actions.loadSheetSourceFiles}
                  accept="image/*"
                  multiple
                  onChange={event => {
                    void handleSheetSourceFiles(event.currentTarget.files, activePage?.pageId)
                    event.currentTarget.value = ''
                  }}
                />
              </>
            )}
          </TooltipTarget>
          <p className="paperSheetImportHint">{['continuous', 'infinite'].includes(getSheetViewLayout(template).frameAxis?.type ?? '') ? uiText.sources.addHintContinuous : uiText.sources.addHint}</p>
          <Tooltip label={uiText.sheet.imageCorrectionTitle}>
            <button
              type="button"
              aria-label={uiText.sheet.imageCorrection}
              className={editMode === 'calibrate' ? 'activeToolButton' : ''}
              disabled={!activePageImage.imageUrl}
              onClick={() => void startCalibrationWithLoupe()}
            >
              {uiText.sheet.imageCorrection}
            </button>
          </Tooltip>
          <TooltipTarget label={uiText.sheet.imageOpacityTitle}>
            {tooltipProps => (
              <label className="compactControl topOpacityControl" {...tooltipProps}>
                {uiText.sheet.imageOpacity}
                <ScrubbableNumberInput
                  value={Math.round(activePageImage.settings.opacity * 100)}
                  min={0}
                  max={100}
                  pixelsPerStep={2}
                  ariaLabel={uiText.sheet.imageOpacity}
                  ariaValueText={value => `${value}%`}
                  disabled={!activePageImage.sourceId}
                  onChange={value => updateActivePageAlignment({ opacity: value / 100 })}
                />
              </label>
            )}
          </TooltipTarget>
          <TooltipTarget label="紙シート画像の入力レベルを補正します。">
            {tooltipProps => {
              const levelCorrection = activePageLevelCorrectionSettings()
              return (
                <div className="compactControl topCheckboxControl sheetLevelCorrectionControl" {...tooltipProps}>
                  <input
                    type="checkbox"
                    aria-label="レベル補正"
                    checked={levelCorrection.enabled}
                    disabled={!activePageImage.imageUrl}
                    onChange={event => toggleActivePageLevelCorrection(event.currentTarget.checked)}
                  />
                  <button
                    type="button"
                    className="levelCorrectionInlineButton"
                    disabled={!activePageImage.imageUrl}
                    onClick={() => setSheetLevelCorrectionDialogOpen(true)}
                  >
                    レベル補正
                  </button>
                </div>
              )
            }}
          </TooltipTarget>
          {autoCalibrationMessage && <p className="muted calibrationStatus" role="status">{autoCalibrationMessage}</p>}
          <PaperSheetAssignmentEditor
            pages={sheetPages}
            pageStates={project.sheetView.pages}
            sources={project.sheetView.sources}
            activePageId={activePage?.pageId}
            onPageSelect={setActivePageIndex}
            onAssign={handleAssignSheetSource}
            onRemove={handleRemoveSheetSource}
          />
        </div>
      </ActionMenu>
    </>
  ) : null

  return (
    <div className="appShell" onContextMenu={event => event.preventDefault()} onDropCapture={imageRecoveryOpen ? undefined : handleDocumentDrop}
      onDragOverCapture={event => { if (Array.from(event.dataTransfer.types ?? []).includes('Files')) event.preventDefault() }}>
      <input hidden type="file" ref={projectInputRef} accept={XSR_PROJECT_FILE_ACCEPT} aria-label="ショートカットからXSRを開く" onChange={event => { handleLoadProject(event.currentTarget.files); event.currentTarget.value = '' }} />
      <header className={`topBar ${appKind === 'remap' && panel === 'sheet' ? 'remapTopBar' : ''}`}>
        <div className="topIdentity">
          <AppNavigationMenu
            appName={appProfile.appName}
            appVersion={APP_VERSION}
            panels={appProfile.panels}
            panel={panel}
            onSelect={switchPanel}
            onLoadProject={files => void handleLoadProject(files)}
            onOpenProject={handleOpenProject}
            onRecoverSheetImage={appKind === 'remap' && panel !== 'template' ? () => setImageRecoveryOpen(true) : undefined}
            onOpenClip={handleOpenClip}
            onLoadXdts={files => void handleLoadXdts(files)}
            onLoadClip={handleLoadClip}
            onLoadTemplate={files => void handleImportTemplate(files)}
            onSaveProject={() => void handleSaveProjectFile()}
            onSaveProjectAs={() => void handleSaveProjectFile({ saveAs: true })}
            onSaveTemplate={() => void handleSaveTemplateJson()}
            onResetApp={handleResetApp}
            onOpenSheetImageExport={handleOpenSheetImageExport}
            correctedSheetImagePageCount={correctedSheetImagePageCount}
            correctedSheetImageExportSaving={correctedSheetImageExportSaving}
            onSaveCorrectedSheetImages={saveCorrectedSheetImages}
            dialogueAudioExportSaving={dialogueAudioExportSaving}
            onSaveDialogueAudioTracks={saveDialogueAudioTracks}
            onSaveXdts={() => openTimingExportDialog('xdts')}
            onSaveAeJsx={() => openTimingExportDialog('ae-jsx')}
            onSendAfterEffects={canSendToAfterEffects ? () => openTimingExportDialog('ae-send') : undefined}
            onCreateClip={() => openTimingExportDialog('clip')}
            onOpenPaperTranscription={panel === 'sheet' ? () => { setPaperTranscriptionStarted(true); setPaperTranscriptionOpen(true) } : undefined}
          />
          <span className="topBrand">
            <strong>{appProfile.appName}</strong>
          </span>
        </div>
        <div className="topActions">
          {appKind === 'remap' && panel === 'sheet' && <RemapWorkspaceBar project={project} mode={workMode} onModeChange={handleWorkModeChange}
            baseProcessId={baseProcessId} onBaseProcessChange={handleBaseProcessChange} protected={activeSheetRevision.protected}
            processId={newImageProcessId} onProcessChange={handleNewImageProcessChange} />}
          <CutMetadataActionMenu
            project={project}
            template={template}
            onMetadataChange={handleUpdateCutMetadata}
            onDurationChange={durationFrames => runProjectCommand(sourceProject => updateLogicalSheetSettings(sourceProject, { durationFrames }))}
          />
          <div className="topUtilityActions">
            <Tooltip label={uiText.actions.undo}>
              <IconButton data-timing-edit-boundary="manual" onClick={panel === 'template' ? templateHistoryControls?.undo : handleUndo} disabled={panel === 'template' ? !templateHistoryControls?.canUndo : !valueDraftActive && history.past.length === 0} aria-label={uiText.actions.undo}><UndoIcon /></IconButton>
            </Tooltip>
            <Tooltip label={uiText.actions.redo}>
              <IconButton onClick={panel === 'template' ? templateHistoryControls?.redo : handleRedo} disabled={panel === 'template' ? !templateHistoryControls?.canRedo : valueDraftActive || history.future.length === 0} aria-label={uiText.actions.redo}><RedoIcon /></IconButton>
            </Tooltip>
            <Tooltip label={`${appProfile.appName}のクイックガイドと詳しい使い方を開く`}>
              <IconButton onClick={() => setAppHelpDialogOpen(true)} aria-label="ヘルプ"><HelpIcon /></IconButton>
            </Tooltip>
          </div>
        </div>
      </header>

      <main className={`mainPane ${panel === 'template' ? 'templateMainPane' : ''}`.trim()}>
        {panel === 'sheet' && (
          <div className="editorAudioWorkspace">
            <SheetPanel
            appKind={appKind}
            collapseEditorPanes={collapseEditorSheetPanes}
            project={project}
            referenceProject={referenceProject}
            actionCellTransferGhost={actionCellTransferGhost}
            actionCellTransferControls={actionCellTransferPlan && <ActionCellTransferPreview plan={actionCellTransferPlan} template={template}
              onCancel={() => setActionCellTransferPlan(null)} onApply={handleApplyActionCellTransfer} />}
            referenceOpacity={activeSheetRevision.reference?.opacity ?? 0.28}
            exportProfileId={exportProfileId}
            template={template}
            templatePresets={sheetTemplatePresets}
            selectedPresetId={project.studioPresetId ?? sheetTemplatePresets.find(preset => preset.sheetTemplate.templateId === template.templateId)?.presetId}
            onPresetSelect={handlePresetSelect}
            railExternalActions={sheetRailExternalActions}
            projectCuts={projectCuts}
            activeCutId={projectDocumentSnapshot.activeCutId}
            onSwitchProjectCut={handleSwitchProjectCut}
            onAddSharedCut={handleAddSharedCut}
            onDeleteSharedCut={handleDeleteSharedCut}
            sheetRevisions={sheetRevisions}
            activeSheetRevisionId={activeSheetRevision.revisionId}
            onSwitchSheetRevision={handleSwitchSheetRevision}
            onAddSheetRevision={handleAddSheetRevision}
            onRenameSheetRevision={handleRenameSheetRevision}
            onToggleSheetRevisionProtected={handleToggleSheetRevisionProtected}
            onToggleSheetRevisionSourceReference={handleToggleSheetRevisionSourceReference}
            onDeleteSheetRevision={handleDeleteSheetRevision}
            onSetSharedCutNumbersVisible={visible => runProjectCommand(sourceProject => updateSheetViewState(sourceProject, {
              metadataDisplay: { ...sourceProject.sheetView.metadataDisplay, sharedCutNumbers: visible },
            }))}
            sheetPages={sheetPages}
            activePageIndex={clampedActivePageIndex}
            setActivePageIndex={setActivePageIndex}
            sheetView={project.sheetView}
            assets={materialAssets}
            runtimeSourceImageUrls={runtimeSourceImageUrls}
            activePageImage={activePageImage}
            selectedKeyId={selection.keyId}
            selectedHit={selection.hit}
            audioPlayheadFrame={audioPlayheadFrame}
            audioPlayheadStore={audioPlayheadStore}
            selectedSoundCueId={selectedSoundCueId}
            selectedCameraCueId={selectedCameraCueId}
            timingDraftValue={valueDraft}
            timingDraftActive={valueDraftActive}
            timingStopLabel={timingStopLabel}
            timingInputDisabled={Boolean(activeSheetRevision.protected || actionCellTransferPlan || timingStopLabel)}
            onTimingInputCharacter={handleTimingCharacterInput}
            onTimingInputBackspace={handleTimingInputBackspace}
            onTimingInputCommit={handleTimingInputCommit}
            onTimingInputMove={handleTimingInputMove}
            scrollRequest={sheetScrollRequest}
            rangeSelection={rangeSelection}
            timingClipboard={timingClipboard}
            soundCueClipboard={soundCueClipboard}
            cameraCueClipboard={cameraCueClipboard}
            activeCorrectionLayerId={activeCorrectionLayerId}
            workMode={appKind === 'remap' ? workMode : undefined}
            newImageProcessId={newImageProcessId}
            clipDropContext={clipDropContext}
            setActiveCorrectionLayerId={handleActiveCorrectionLayerChange}
            editMode={editMode}
            setEditMode={setEditMode}
            zoom={zoom}
            setZoom={setZoom}
            zoomMode={zoomMode}
            onStatusHint={setStatusHint}
            suppressAssetPreview={assetDropMenu !== null}
            showTemplate={showTemplate}
            showTemplateGuides={showTemplateGuides}
            showTemplateLabels={showTemplateLabels}
            showInputContent={showInputContent}
            showAnnotations={showAnnotations}
            onShowTemplateChange={setShowTemplate}
            onShowTemplateGuidesChange={setShowTemplateGuides}
            onShowTemplateLabelsChange={setShowTemplateLabels}
            onShowInputContentChange={setShowInputContent}
            onShowAnnotationsChange={setShowAnnotations}
            onContinuationDisplayChange={(role, visible) => runProjectCommand(sourceProject => updateSheetViewState(sourceProject, {
              continuationDisplay: { ...sourceProject.sheetView.continuationDisplay, [role]: visible },
            }))}
            penColor={penColor}
            setPenColor={setPenColor}
            penWidth={penWidth}
            setPenWidth={setPenWidth}
            eraserWidth={eraserWidth}
            setEraserWidth={setEraserWidth}
            textFontSizePx={activeMemoTextFontSizePx}
            memoWritingMode={memoWritingMode}
            onMemoWritingModeChange={setMemoWritingMode}
            timingTextFontSizePx={activeTextFontSizePx}
            selectedTextAnnotationId={selectedTextAnnotation?.annotationId ?? null}
            editingTextAnnotationId={editingTextAnnotation?.annotationId ?? null}
            hasSelectedTextTarget={hasSelectedTextTarget}
            textFontSizeDisabled={isTextFontSizeDisabled}
            onTextFontSizeChange={handleTextFontSizeChange}
            textSizeControl={controller.textSizeControl}
            onMemoTextFontSizeChange={handleMemoTextFontSizeChange}
            onUpsertTimelineMemoText={handleUpsertTimelineMemoText}
            onUpdateTimelineMemoAppearance={handleUpdateTimelineMemoAppearance}
            onMetadataChange={handleUpdateCutMetadata}
            onDurationChange={durationFrames => runProjectCommand(sourceProject => updateLogicalSheetSettings(sourceProject, { durationFrames }))}
            onFormFieldChange={(definition, value, pageId) => runProjectCommand(sourceProject => updateSheetFormField(sourceProject, definition, value, pageId))}
            autoCalibrationRunning={autoCalibrationRunning}
            autoCalibrationMessage={autoCalibrationMessage}
            autoCalibrationOverlay={autoCalibrationOverlay}
            onCellClick={handleCellClick}
            onCellSelect={handleCellSelect}
            onRangeSelect={handleRangeSelect}
            onSoundCueSelect={handleSoundCueSelect}
            onSoundCueEdit={openSoundCueEditor}
            onSoundRangeEdit={openSoundCueEditorForRange}
            onSoundCueTransform={handleTransformSoundCue}
            onCameraCueSelect={handleCameraCueSelect}
            onCameraCueEdit={openCameraCueEditor}
            onCameraRangeEdit={openCameraCueEditorForRange}
            onCameraCueTransform={handleTransformCameraCue}
            onSetNullAtHit={handleSetNullAtHit}
            onSetTimingSpecialAtHit={handleSetTimingSpecialAtHit}
            onSetTimingReferenceAtHit={handleSetTimingReferenceAtHit}
            timingInputCircles={timingInputCircles}
            onToggleTimingInputCircle={handleToggleTimingInputCircle}
            onOpenActionCellTransfer={handleOpenActionCellTransfer}
            onDeleteEventAtHit={handleDeleteEventAtHit}
            onKeySelect={handleKeySelect}
            onStackGuideSelect={handleStackGuideSelect}
            onDeleteEvent={handleDeleteEvent}
            onCopyRange={() => copySelectedTimingRange('copy')}
            onCutRange={() => copySelectedTimingRange('cut', false)}
            onCutRangeRipple={() => copySelectedTimingRange('cut', true)}
            onPasteTiming={pasteTimingClipboard}
            onCopySoundCues={() => copySelectedSoundCueRange('copy')}
            onCutSoundCues={() => copySelectedSoundCueRange('cut')}
            onDeleteSoundCues={handleDeleteEvent}
            onPasteSoundCues={pasteSelectedSoundCueRange}
            onCopyCameraCues={() => copySelectedCameraCueRange('copy')}
            onCutCameraCues={() => copySelectedCameraCueRange('cut')}
            onDeleteCameraCues={handleDeleteEvent}
            onPasteCameraCues={pasteSelectedCameraCueRange}
            onOpenFrameOperation={openFrameOperationDialog}
            onCreateTimelineMemo={handleCreateTimelineMemo}
            onCreateTimelineMemoForCue={handleCreateTimelineMemoForCue}
            onDeleteTimelineMemo={handleDeleteTimelineMemo}
            onUpdateTimelineMemoPlacement={handleUpdateTimelineMemoPlacement}
            onAppendTimelineMemoStroke={handleAppendTimelineMemoStroke}
            onEraseTimelineMemoStroke={handleEraseTimelineMemoStroke}
            onClearTimelineMemoStrokes={handleClearTimelineMemoStrokes}
            onClearSelection={handleClearSelection}
            onAssetSheetSources={assetIds => handleAssetSheetSources(assetIds, activePage?.pageId)}
            onAssetDrop={(files, hit, position) => void handleAssetFiles(files, hit, position)}
            onAssetFiles={files => void handleAssetFiles(files)}
            onAssetRoots={roots => void handleAssetRootCandidates(roots)}
            onAssetNativePaths={(paths, options) => void handleAssetNativePaths(paths, null, undefined, options)}
            onDropDiagnostic={recordDropDiagnostic}
            onAssetAssign={handleAssignAsset}
            onRegisteredCellAssign={handleAssignRegisteredCell}
            onClipLayerAssign={handleAssignClipLayer}
            clipTimelineDocument={projectDocumentSnapshot.clipDocument ? projectDocumentSnapshot : undefined}
            onClipProjectChange={next => runProjectCommand(() => next)}
            onClipCorrespondence={() => setClipCorrespondenceOpen(true)}
            onClipFiles={(files, parentId, beforeId) => void handleClipImageFiles(files, parentId, null, beforeId)}
            onMoveTimelineEvent={handleMoveTimelineEvent}
            onAnnotation={handleAnnotation}
            onTextAnnotation={handleTextAnnotation}
            onSelectTextAnnotation={handleSelectTextAnnotation}
            onEditTextAnnotation={handleEditTextAnnotation}
            onUpdateTextAnnotation={handleUpdateTextAnnotation}
            onCommitTextAnnotation={handleCommitTextAnnotation}
            onCancelTextAnnotation={handleCancelTextAnnotation}
            onCommitFocusedTextAnnotationDraft={handleCommitFocusedTextAnnotationDraft}
            onEraseAnnotation={handleEraseAnnotation}
            onCalibrationPoints={updatePageCalibrationPoints}
            onClearPageAnnotations={pageId => runProjectCommand(sourceProject => clearAnnotationsForPage(sourceProject, pageId))}
            onClearAllAnnotations={() => {
              if (!window.confirm(uiText.actions.clearAllInkConfirm)) return
              runProjectCommand(clearAnnotations)
            }}
            onUpdateActivePageAlignment={updateActivePageAlignment}
            onStartSheetImageWarp={startSheetImageWarp}
            onDisableSheetImageWarp={disableSheetImageWarp}
            onAutoDetectSheetImageWarp={autoDetectSheetImageWarp}
            onApplySheetImageWarp={applySheetImageWarp}
            onUpdateTiming={updateTiming}
            onSetViewMode={viewMode => runProjectCommand(sourceProject => updateSheetViewState(sourceProject, { viewMode }))}
            onDeleteKey={handleDeleteCspCard}
            onUpdateKeyCspCellName={handleUpdateKeyCspCellName}
            onUpdateKeySheetLabel={handleUpdateKeySheetLabel}
            onMoveKeyBindingProcess={handleMoveKeyBindingProcess}
            onRenameProductionStage={handleRenameProductionStage}
            onRenameCorrectionLayer={handleRenameCorrectionLayer}
            onCreateStackGuideLabel={handleCreateStackGuideLabel}
            onUpdateStackGuideLabel={handleUpdateStackGuideLabel}
            onUpdateStackGuideRegistration={handleUpdateStackGuideRegistration}
            onDeleteStackGuideLabel={handleDeleteStackGuideLabel}
            onAssignAssetToStackGuideLabel={handleAssignAssetToStackGuide}
            onAssignAssetsToStackGuideLabel={handleAssignAssetsToStackGuide}
            onRegisterAssetsToCspTrack={handleRegisterAssetsToCspTrack}
            onRegisterAssetsToNewCspTrack={handleRegisterAssetsToNewCspTrack}
            onCreateUnplacedCspCard={handleCreateUnplacedCspCard}
            onRegisterKeyToCspTrack={handleRegisterKeyToCspTrack}
            onAddOverlayPaperTrack={handleAddOverlayPaperTrack}
            onUpdatePaperTrack={handleUpdatePaperTrack}
            onDeletePaperTrack={handleDeletePaperTrack}
            onCopyAeKeyframeData={handleCopyAeKeyframeData}
            onAddTimelineLane={handleAddTimelineLane}
            onUpdateTimelineLane={handleUpdateTimelineLane}
            onDeleteTimelineLane={handleDeleteTimelineLane}
            onApplyNameNormalization={handleApplyNameNormalization}
            onAssignAssetToKey={handleAssignAssetToKey}
            onReorderCspStackItem={handleReorderCspStackItem}
            onReorderProductionStage={handleReorderProductionStage}
            onReorderCorrectionLayer={handleReorderCorrectionLayer}
            onDeleteCorrectionLayer={handleDeleteCorrectionLayer}
            />
            {(
              <DialogueAudioTimeline
                key={projectDocumentSnapshot.activeCutId}
                cutState={dialogueAudioCutState}
                audioSelection={dialogueAudioSelection}
                fps={project.logicalSheet.fps}
                frameOrigin={project.logicalSheet.frameOrigin}
                cutDurationFrames={project.logicalSheet.durationFrames}
                activeRevisionId={activeSheetRevision.revisionId}
                soundCues={project.timedRangeCues.filter(cue => cue.role === 'sound')}
                soundSectionLabel={project.logicalSheet.timelineSections.find(section => section.role === 'sound')?.label ?? 'SOUND'}
                soundLanes={timelineLanesForLayout(project).sound ?? []}
                selectedSoundCueId={selectedSoundCueId}
                soundCueNavigationRequest={soundCueNavigationRequest}
                onCutStateChange={handleDialogueAudioCutStateChange}
                onAudioSelectionChange={handleDialogueAudioSelectionChange}
                onWorkspaceFocus={handleDialogueAudioFocus}
                canUndo={history.past.length > 0}
                canRedo={history.future.length > 0}
                onUndo={handleUndo}
                onRedo={handleRedo}
                onCutDurationChange={durationFrames => runProjectCommand(sourceProject => updateLogicalSheetSettings(sourceProject, { durationFrames }))}
                onPlayheadChange={handleAudioPlayheadChange}
                onSoundCueSelect={cueId => handleSoundCueSelect(cueId, 'audio')}
                onSoundCueEdit={openSoundCueEditor}
                onSoundCueTransform={handleTransformSoundCue}
                onSoundCandidateEdit={openSoundCueEditorForAudioCandidate}
                onAutoCreateDialogueRegions={handleAutoCreateDialogueRegions}
              />
            )}
          </div>
        )}
        {panel === 'template' && (
          <TemplateWorkspace
            project={project}
            template={template}
            initialDraftTemplate={templateDraftForMount?.dirty ? templateDraftForMount.template : undefined}
            initialDraftDirty={templateDraftForMount?.dirty ?? false}
            initialHistory={templateDraftForMount?.history}
            onHistoryControlsChange={setTemplateHistoryControls}
            onDraftStateChange={state => { templateDraftState.current = state }}
            onLoadTemplate={handleLoadTemplate}
            onSaveTemplate={handleSaveTemplateJson}
            onApplyTemplate={handleApplyTemplateDraft}
            onCreateTemplateDraft={handleCreateTemplateDraft}
            onUpdateCorrectionLayers={handleUpdateCorrectionLayers}
          />
        )}
      </main>

      {sheetImageExportDraft && (
        <SheetImageExportDialog
          project={baseTimingProject(project)}
          template={template}
          cutGroup={{ activeCutId: projectDocumentSnapshot.activeCutId, cuts: projectCuts }}
          initialOptions={sheetImageExportDraft}
          onClose={() => setSheetImageExportDraft(null)}
          onExport={handleSaveSheetImageExport}
        />
      )}

      {appHelpDialogOpen && (
        <RemapHelpDialog appName={appProfile.appName} initialTopic={panel === 'template' ? 'template' : workMode} onClose={() => setAppHelpDialogOpen(false)} />
      )}

      {imageRecoveryOpen && <SheetImageRecoveryDialog onClose={closeImageRecovery} onRecovered={controller.openRecoveredSheet} />}
      {controller.projectPathWarning && <ProjectPathWarningDialog message={controller.projectPathWarning} onClose={controller.dismissProjectPathWarning} />}
      {timingExportDialog?.kind === 'clip' && <ClipExportDialog document={projectDocumentSnapshot} initialDirectory={initialDirectory} initialRole={timingExportDialog.timingSourceRole} onClose={() => setTimingExportDialog(null)} onSaved={message => setExportOperationNotice({ message })} onCanvasSaved={canvas => {
        if (project.clipDocument && !project.clipDocument.source && JSON.stringify(project.clipDocument.canvas) !== JSON.stringify(canvas)) runProjectCommand(current => ({ ...current, clipDocument: { ...current.clipDocument!, canvas } }))
      }} />}
      {clipImportFile && <ClipImportDialog file={clipImportFile.file} document={projectDocumentSnapshot} onClose={() => setClipImportFile(null)} onImport={handleImportClip} />}
      {clipCorrespondenceOpen && project.logicalSheet.processTimings && <ClipCorrespondenceDialog key={project.projectId} document={projectDocumentSnapshot} onClose={() => setClipCorrespondenceOpen(false)} onApply={handleClipCorrespondence} />}

      {timingExportDialog && timingExportDialog.kind !== 'clip' && (timingExportPlan || timingExportDialog.kind === 'ae-jsx' || timingExportDialog.kind === 'ae-send') && (
        <TimingExportDialog
          state={timingExportDialog}
          timelineSections={project.logicalSheet.timelineSections}
          issues={timingExportIssues}
          afterEffectsSending={afterEffectsSending}
          onChangeRole={updateTimingExportRole}
          onChangeOptions={updateTimingExportOptions}
          onCancel={() => setTimingExportDialog(null)}
          onConfirm={confirmTimingExport}
        />
      )}

      {xdtsImportDialog && (
        <XdtsImportDialog
          state={xdtsImportDialog}
          template={template}
          onChange={updateXdtsImportDialog}
          onCancel={() => setXdtsImportDialog(null)}
          onConfirm={confirmXdtsImport}
        />
      )}

      {paperTranscriptionStarted && activePage && (
        <PaperTranscriptionDialog
          key={`${project.projectId}:${paperTranscriptionScope}:${project.logicalSheet.processTimings?.activeProcessId ?? 'base'}`}
          open={paperTranscriptionOpen}
          project={project}
          template={template}
          scopeKey={paperTranscriptionScope}
          runtimeImageUrls={runtimeSourceImageUrls}
          initialRange={{ from: activePage.frameStart, to: activePage.frameEnd }}
          onClose={() => setPaperTranscriptionOpen(false)}
          onApply={handleApplyPaperTranscription}
        />
      )}

      {soundCueDialog && (() => {
        const sectionLabel = project.logicalSheet.timelineSections
          .find(section => section.role === 'sound')
          ?.label ?? 'SOUND'
        return (
          <SoundCueDialog
            state={soundCueDialog}
            cue={soundCueDialog.cueId === selectedSoundCue?.cueId ? selectedSoundCue : null}
            sectionLabel={sectionLabel}
            fps={project.logicalSheet.fps}
            frameMin={project.logicalSheet.frameOrigin}
            frameMax={project.logicalSheet.frameOrigin + project.logicalSheet.durationFrames - 1}
            labelHistory={soundLabelHistory}
            soundLanes={timelineLanesForLayout(project).sound ?? []}
            soundCues={project.timedRangeCues.filter(cue => cue.role === 'sound')}
            onSubmit={submitSoundCueDialog}
            onCancel={() => setSoundCueDialog(null)}
          />
        )
      })()}

      {cameraCueDialog && (() => {
        return (
          <CameraCueDialog
            state={cameraCueDialog}
            cue={cameraCueDialog.cueId === selectedCameraCue?.cueId ? selectedCameraCue : null}
            fps={project.logicalSheet.fps}
            frameMin={project.logicalSheet.frameOrigin}
            frameMax={project.logicalSheet.frameOrigin + project.logicalSheet.durationFrames - 1}
            instructionHistory={cameraInstructionHistory}
            pointLabelHistory={cameraPointLabelHistory}
            onSubmit={submitCameraCueDialog}
            onCancel={() => setCameraCueDialog(null)}
          />
        )
      })()}

      {sheetLevelCorrectionDialogOpen && (
        <LevelCorrectionDialog
          title="紙シートのレベル補正"
          imageUrl={activePageImage.imageUrl}
          settings={activePageLevelCorrectionSettings()}
          onChange={updateActivePageLevelCorrection}
          onClose={() => setSheetLevelCorrectionDialogOpen(false)}
        />
      )}

      {frameOperationDialog && (
        <FrameOperationDialog
          state={frameOperationDialog}
          project={project}
          onSubmit={applyFrameOperation}
          onClose={() => setFrameOperationDialog(null)}
        />
      )}

      {calibrationLoupeOpen && editMode === 'calibrate' && activePage && activePageImage.imageUrl && (
        <CalibrationLoupeDialog
          key={`${activePage.pageId}:${activeCalibrationPointsKey}`}
          imageUrl={activePageImage.imageUrl}
          template={template}
          points={activeCalibrationPoints}
          autoCalibrationRunning={autoCalibrationRunning}
          autoCalibrationMessage={autoCalibrationMessage}
          onPoints={(points, enabled) => updatePageCalibrationPoints(activePage, points, enabled)}
          onAutoDetect={autoDetectSheetImageWarp}
          onApply={applySheetImageWarp}
          onClose={closeCalibrationLoupe}
        />
      )}

      {assetDropMenu && (
        <AssetDropProcessMenu
          state={assetDropMenu}
          project={project}
          onSelect={slotId => assignAssetToKeySlot(assetDropMenu.assetId, assetDropMenu.keyId, slotId, assetDropMenu.hit)}
          onCancel={() => setAssetDropMenu(null)}
        />
      )}
      {pendingClipImageDrop && <ClipImageDropDialog pending={pendingClipImageDrop} onClose={() => setPendingClipImageDrop(null)} onApply={applyClipImageDrop} />}

      <aside className="inspector">
        <h2>{uiText.inspector.title}</h2>
        <dl>
          <dt>{uiText.inspector.frame}</dt>
          <dd>{selectedFrameSummary}</dd>
          <dt>{uiText.inspector.track}</dt>
          <dd>{selectedSoundCue ? selectedSoundCue.laneId : rangeSelection ? rangeSelection.paperTrack ?? rangeSelection.columnId : selection.hit?.paperTrack ?? '-'}</dd>
          <dt>{uiText.inspector.sheetRole}</dt>
          <dd>{selectedSoundCue ? 'SOUND' : rangeSelection ? rangeSelection.role === 'cell' ? uiText.sheetRoles.cell : rangeSelection.role.toUpperCase() : selection.hit ? sheetRoleLabel(sheetRoleForHit(selection.hit)) : '-'}</dd>
          <dt>{uiText.inspector.process}</dt>
          <dd>{activeCorrectionLayer?.label ?? '-'}</dd>
          <dt>{uiText.inspector.key}</dt>
          <dd>{selectedKeySummary}</dd>
          <dt>{uiText.inspector.duration}</dt>
          <dd>{project.logicalSheet.durationFrames}F / {roundForInput(project.logicalSheet.durationFrames / project.logicalSheet.fps)}s</dd>
          <dt>{uiText.inspector.pages}</dt>
          <dd>{sheetPages.length}</dd>
        </dl>
        <div className="divider" />
        <DocumentFileButton label={uiText.actions.loadProject} accept={XSR_PROJECT_FILE_ACCEPT} onOpen={handleOpenProject} onLoad={handleLoadProject} />
      </aside>

      <footer className="statusBar">
        <span className="statusSelection">{statusSelectionText}</span>
        {exportOperationNotice ? (
          <span className="exportOperationNotice" role={exportOperationNotice.error ? 'alert' : 'status'}>
            <strong>{exportOperationNotice.error ? '⚠' : '✓'} {exportOperationNotice.message}</strong>
            {exportOperationNotice.directoryPath && <button type="button" onClick={() => void handleOpenExportDirectory()}>フォルダを開く</button>}
            <button type="button" className="dismiss" aria-label="書き出し通知を閉じる" onClick={() => setExportOperationNotice(null)}>×</button>
          </span>
        ) : statusHintText === uiText.statusHints.timingSymbols ? (
          <span className="statusHint statusTimingSymbols" title={statusHintText}>
            <span className="statusTimingSymbolsFull">{statusHintText}</span>
            <span className="statusTimingSymbolsCompact">{uiText.statusHints.timingSymbolsCompact}</span>
          </span>
        ) : statusHintText && <span className={activeStatusHint ? 'statusHint active' : 'statusHint'}>{statusHintText}</span>}
        <span className="statusIssueSummary">{uiText.issue.errorCount(issueErrorCount)} / 警告 {issueWarningCount}件</span>
      </footer>
    </div>
  )
}
