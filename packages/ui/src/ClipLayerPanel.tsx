import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { AudioPlayheadStore } from './audioPlayheadStore'
import { heldClipKey, clipTrackExposures, type SheetTimingRole, addClipLayers, allProcessEvents, clipCelRoot, clipEffectiveCel, clipNodePath, createClipNode, deleteClipLayer, moveClipLayer, setClipTarget, sortClipCelsByName, unsetClipTarget, updateClipLayer, type ClipLayerNode, type CutProject, type SheetHit } from '@xsheet-remap/core'
import { isTauriHost } from '@xsheet-remap/adapters'
import { collectAssetFilesFromDrop } from './assetFiles'
import { createStackGuideLabel } from '@xsheet-remap/core'
import { avoidInternalDragPreview, setInternalDragDropValidity, startInternalPointerDrag, subscribeInternalDrag } from './internalDrag'
import { AssetFloatingPreview } from './assetPreview'
import { initialAssetPreviewRect } from './assetPreviewModel'
import { ClipLayerAppearance } from './ClipLayerAppearance'
import { ClipLayerTreeItem } from './ClipLayerTreeItem'
import { ClipLayerIcon, clipLayerKindLabel } from './ClipLayerIcons'
import { ClipAudioImport } from './ClipAudioImport'
import { ClipCelAssignment } from './ClipCelAssignment'
import { ProcessSettingsDialog } from './ProcessSettingsDialog'
import { updateCorrectionLayers } from '@xsheet-remap/core'
import { clipLayerDropAtElement, clipLayerFileDropAllowed, subscribeNativeLayerHover, type ClipLayerDropTarget } from './clipLayerDrop'
import { TooltipSuppressionProvider, TooltipTarget } from './Tooltip'
import { subscribeNativeFileDragPreview } from './nativeFileDragPreview'
import { useClipLayerPreview } from './useClipLayerPreview'
import './styles/clip-layers.css'

export interface ClipLayerPanelProps {
  project: CutProject
  activeCutId: string
  activeSheetRevisionId?: string
  playback?: { store: AudioPlayheadStore; role: SheetTimingRole }
  activeProcessId: string
  onProcessChange: (id: string) => void
  onChange: (project: CutProject) => void
  onFiles: (files: File[], parentId: string | null, beforeId?: string) => void
  onSelectKey: (id: string) => void
  selectedHit: SheetHit | null
  disabled?: boolean
  filterProcess: boolean
  onFilterProcess: (enabled: boolean) => void
  onAddColumn: () => void
  onNormalizeNames: () => void
  onOpenCorrespondence?: () => void
  onAddGuide: (kind: 'background' | 'book' | 'memo') => void
}

const noClock = () => () => {}
export function ClipLayerPanel(props: ClipLayerPanelProps) {
  const { project } = props, document = project.clipDocument!
  const latestProject = useRef(project)
  useEffect(() => { latestProject.current = project }, [project])
  const [manualId, setManualId] = useState<string | null>(null), [notice, setNotice] = useState('')
  const [processSettingsOpen, setProcessSettingsOpen] = useState(false)
  const [dropState, setDropState] = useState<{ project: CutProject; target: ClipLayerDropTarget & { valid: boolean } } | null>(null)
  const dropTarget = dropState?.project === project ? dropState.target : null
  const setDropTarget = useCallback((target: (ClipLayerDropTarget & { valid: boolean }) | null) => {
    setDropState(current => current?.project === project && JSON.stringify(current.target) === JSON.stringify(target) ? current : target ? { project, target } : null)
  }, [project])
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(document.nodes.filter(node => node.expanded === false || node.expanded === undefined && node.id.startsWith('process:') && node.id !== `process:${props.activeProcessId}`).map(node => node.id))), [search, setSearch] = useState(''), [unusedOnly, setUnusedOnly] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false), [previewRect, setPreviewRect] = useState(initialAssetPreviewRect)
  const [paperTrack, setPaperTrack] = useState(project.logicalSheet.paperTracks[0]?.paperTrack ?? '')
  const [mappingProcessId, setMappingProcessId] = useState(props.activeProcessId)
  const [pathDraft, setPathDraft] = useState<{ slotId?: string; value: string } | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const panel = useRef<HTMLElement>(null)
  const dragged = useRef(false)
  const [dragActive, setDragActive] = useState(false)
  const [nativeDragActive, setNativeDragActive] = useState(false)
  useEffect(() => subscribeNativeFileDragPreview(feedback => setNativeDragActive(feedback !== null)), [])
  const [policyMenu,setPolicyMenu] = useState<string | null>(null)
  const playbackRole = props.playback?.role
  const tracks = useMemo(() => playbackRole ? clipTrackExposures(project,props.activeCutId,playbackRole) : [], [project,props.activeCutId,playbackRole])
  const celByAddress = useMemo(() => new Map(document.nodes.map(node => [JSON.stringify([node.parentId,node.name]), node])), [document.nodes])
  const activeIds = useSyncExternalStore(props.playback?.store.subscribe ?? noClock, () => {
    if (!props.playback) return '[]'
    const frame = props.playback.store.getSnapshot().frame-project.logicalSheet.frameOrigin
    return JSON.stringify(tracks.flatMap(t=>{
      const value=heldClipKey(t.frames,frame)?.value
      const cel=value!=null && celByAddress.get(JSON.stringify([t.node.id,value]))
      return cel?[cel.id]:[]
    }))
  })
  const exposed = useMemo(()=>new Set<string>(JSON.parse(activeIds)),[activeIds])
  const [manualHit, setManualHit] = useState<SheetHit | null>()
  const hit = props.selectedHit
  const contextualTrack = playbackRole && hit?.paperTrack ? tracks.find(t => t.slot?.paperTrack === hit.paperTrack && t.slot?.correctionLayerId === props.activeProcessId) : undefined
  const contextualValue = hit && heldClipKey(contextualTrack?.frames, hit.frame-project.logicalSheet.frameOrigin)?.value
  const contextual = contextualTrack && contextualValue != null ? clipEffectiveCel(document,contextualTrack.node.id,contextualValue) : undefined
  const selectedId = manualHit === hit ? manualId : contextual?.id ?? manualId
  function setSelectedId(id: string) { setManualHit(hit); setManualId(id) }
  const reveal = new Set<string>()
  if (selectedId) {
    let parent = document.nodes.find(node => node.id === selectedId)?.parentId
    while (parent) { reveal.add(parent); parent = document.nodes.find(n=>n.id===parent)?.parentId ?? null }
  }
  const selected = document.nodes.find(node => node.id === selectedId)
  const parentId = selected && ['folder', 'animation'].includes(selected.kind) ? selected.id : selected?.parentId ?? null
  const selectedSlot = project.cspTrackSlots.find(slot => slot.paperTrack === paperTrack && slot.correctionLayerId === mappingProcessId)
  const target = document.targets.find(item => item.slotId === selectedSlot?.slotId)
  const targetLabel = target ? clipNodePath(document, target.folderId) : selectedSlot && document.deletedTargetSlotIds?.includes(selectedSlot.slotId) ? 'フォルダー削除済み（CLIP出力から除外）' : '未設定'
  const cellPath = pathDraft && pathDraft.slotId === target?.slotId ? pathDraft.value : target?.cellPath?.join('/') ?? ''
  const preview = useClipLayerPreview(project, selected, props.activeCutId, props.selectedHit, previewOpen)
  const used = useMemo(() => {
    const keys = new Set(allProcessEvents(project.logicalSheet).map(event => event.keyId))
    return new Set(project.bindings.filter(binding => keys.has(binding.keyId)).flatMap(binding => binding.clipLayerId ? [binding.clipLayerId] : []))
  }, [project.bindings, project.logicalSheet])
  const children = useMemo(() => {
    const result = new Map<string | null, ClipLayerNode[]>()
    for (const node of document.nodes) { const siblings = result.get(node.parentId) ?? []; siblings.push(node); result.set(node.parentId, siblings) }
    return result
  }, [document.nodes])
  const selectedCel = selected && clipCelRoot(document, selected.id)
  const sortFolder = selected?.kind === 'animation' ? selected : selectedCel
    ? document.nodes.find(node => node.kind === 'animation' && node.id === selectedCel.parentId) : undefined
  const sortCels = sortFolder ? (children.get(sortFolder.id) ?? []).filter(node => node.kind !== 'audio' && node.kind !== 'video') : []
  const sortDisabled = !sortFolder || sortFolder.locked || sortCels.length < 2 || sortCels.some(node => node.locked)

  function apply(action: () => CutProject) {
    if (props.disabled) return false
    try { const next = action(); if (next !== project) props.onChange(next); setNotice(''); return true } catch (error) { setNotice(error instanceof Error ? error.message : String(error)); return false }
  }

  function select(node: ClipLayerNode) {
    setSelectedId(node.id)
    const cel = clipCelRoot(document, node.id), folderId = cel?.parentId ?? (node.kind === 'animation' ? node.id : undefined)
    const mapped = document.targets.find(item => item.folderId === folderId)
    const slot = project.cspTrackSlots.find(item => item.slotId === mapped?.slotId)
    if (slot?.correctionLayerId) { setMappingProcessId(slot.correctionLayerId); setPaperTrack(slot.paperTrack) }
    const binding = cel && project.bindings.find(item => item.clipLayerId === cel.id)
    if (binding && (!project.logicalSheet.processTimings || slot?.correctionLayerId === props.activeProcessId)) props.onSelectKey(binding.keyId)
  }

  useEffect(() => subscribeInternalDrag(detail => {
    setDragActive(detail.phase === 'start' || detail.phase === 'move')
    if (detail.payload.kind !== 'clip-layer') return
    if (detail.phase === 'cancel') { setDropTarget(null); setInternalDragDropValidity(null); return }
    const pointed = window.document.elementFromPoint?.(detail.clientX, detail.clientY) ?? null
    const destination = clipLayerDropAtElement(document, pointed, detail.clientY, detail.payload.layerId)
    if (!destination) { setDropTarget(null); return }
    const row = pointed?.closest('[data-clip-layer-id]')
    if (row) avoidInternalDragPreview(row.getBoundingClientRect())
    try {
      if (destination.id === detail.payload.layerId) throw new Error('移動先を選んでください。')
      const next = moveClipLayer(project, detail.payload.layerId, destination.parentId, destination.beforeId)
      setInternalDragDropValidity(props.disabled ? 'invalid' : 'valid')
      setDropTarget({ ...destination, valid: !props.disabled })
      if (detail.phase === 'drop' && !props.disabled) { props.onChange(next); setNotice('レイヤーを移動しました。'); setInternalDragDropValidity(null); setDropTarget(null) }
    } catch (error) {
      setInternalDragDropValidity('invalid')
      setDropTarget({ ...destination, valid: false })
      if (detail.phase === 'drop') { setNotice(error instanceof Error ? error.message : String(error)); setDropTarget(null); setInternalDragDropValidity(null) }
    }
  }), [document, project, props, setDropTarget])

  useEffect(() => subscribeNativeLayerHover(destination => setDropTarget(destination ? { ...destination, valid: !props.disabled && clipLayerFileDropAllowed(document, destination) } : null)), [document, props.disabled, setDropTarget])


  function add(kind: 'folder' | 'animation' | 'raster') {
    const base = kind === 'folder' ? 'フォルダー' : kind === 'animation' ? 'A' : 'レイヤー'
    const names = new Set(document.nodes.filter(node => node.parentId === parentId).map(node => node.name))
    let name = base, suffix = 1
    while (names.has(name)) name = `${base} ${++suffix}`
    const node = createClipNode(name, kind, parentId)
    const beforeId = selected?.id === parentId ? children.get(parentId)?.[0]?.id : selected?.id
    if (apply(() => addClipLayers(project, [node], beforeId))) {
      setSelectedId(node.id)
      setCollapsed(current => { const next = new Set(current); if (parentId) next.delete(parentId); return next })
    }
  }

  function removeSelected() {
    if (selected && window.confirm(`「${selected.name}」と中のレイヤーを削除しますか？シート上の番号は残ります。`)) apply(() => deleteClipLayer(project, selected.id))
  }

  function addGuide(kind: 'background' | 'book' | 'memo') {
    if (!selected) { props.onAddGuide(kind); return }
    apply(() => {
      const created = createStackGuideLabel(project, { label: selected.name, kind, gapIndex: 0, correctionLayerId: props.activeProcessId, exportAsStaticCell: false })
      return { ...created.project, stackGuideLabels: created.project.stackGuideLabels.map(label => label.labelId === created.label.labelId ? { ...label, clipLayerId: selected.id } : label) }
    })
  }

  function renderNodes(parent: string | null, depth = 0): React.ReactNode {
    return (children.get(parent) ?? []).map(node => {
      const cel = clipCelRoot(document, node.id), isUsed = Boolean(cel && used.has(cel.id))
      const isFolder = node.kind === 'folder' || node.kind === 'animation'
      if (!isFolder && (search && !node.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()) || unusedOnly && isUsed)) return null
      const ambiguous = cel?.id === node.id && clipEffectiveCel(document, node.parentId!, node.name)?.id !== node.id
      const thumbnail = node.imageDataUrl ?? project.assets.find(asset => asset.assetId === node.assetId)?.thumbnailUrl
      const drop = dropTarget?.id === node.id ? dropTarget : null
      const dropClass = drop ? `clipDrop${drop.placement === 'before' ? 'Before' : drop.placement === 'after' ? 'After' : 'Into'} ${drop.valid ? '' : 'clipDropInvalid'}` : ''
      return <ClipLayerTreeItem key={node.id} node={node} depth={depth} selected={node.id === selectedId} expanded={(!collapsed.has(node.id) || reveal.has(node.id))} className={dropClass} path={clipNodePath(document, node.id)}
        onToggle={() => setCollapsed(current => { const next = new Set(current); if (next.has(node.id)) next.delete(node.id); else next.add(node.id); return next })}
        rowProps={{
          onContextMenu: event => { if (node.animationControl) {event.preventDefault(); select(node); setPolicyMenu(node.id)} },
          onClickCapture: event => { if (dragged.current) { event.preventDefault(); event.stopPropagation(); dragged.current = false } },
          onClick: () => { select(node); panel.current?.focus({ preventScroll: true }) },
          onPointerDown: event => {
            dragged.current = false
            startInternalPointerDrag(event, {
              interactiveTargetSelector: 'button:not(.clipLayerThumbnail),input,select,textarea,a,[contenteditable="true"]',
              begin: () => { if (props.disabled) return null; dragged.current = true; panel.current?.focus({ preventScroll: true }); return { kind: 'clip-layer', layerId: node.id } },
              createPreview: () => ({ primaryText: node.name, secondaryText: clipNodePath(document, node.id), thumbnailUrl: thumbnail }),
            })
          },
        }}
        leading={<TooltipTarget label={node.visible ? 'レイヤーを非表示' : 'レイヤーを表示'}>{tooltip => <button {...tooltip} className="clipLayerEye" type="button" role="checkbox" aria-label={`${node.name}の表示`} aria-checked={node.visible} disabled={props.disabled || node.locked} onClick={event => { event.stopPropagation(); apply(() => updateClipLayer(project, node.id, { visible: !node.visible })) }}><span className={node.visible ? '' : 'clipEyeHidden'}><ClipLayerIcon kind="eye" /></span></button>}</TooltipTarget>}
        thumbnail={thumbnail} thumbnailLabel={node.kind === 'audio' ? `${node.name}の音声操作` : `${node.name}をクイックルック`} onThumbnail={() => { select(node); setPreviewOpen(node.kind !== 'audio') }}
        badges={<>{exposed.has(node.id) && <small>露出中</small>}{project.stackGuideLabels.some(label => label.clipLayerId === node.id) && <TooltipTarget label="シート上の表示フラグに対応">{tooltip => <small {...tooltip}>旗</small>}</TooltipTarget>}{ambiguous ? <TooltipTarget label="同名の下段セルがタイムラインで採用されます">{tooltip => <small {...tooltip}>同名</small>}</TooltipTarget> : cel?.id === node.id && <TooltipTarget label={isUsed ? '現在のタイムラインで使用中' : '現在のタイムラインで未使用'}>{tooltip => <small {...tooltip}>{isUsed ? '使用中' : '未使用'}</small>}</TooltipTarget>}</>}
        name={renamingId === node.id ? <input aria-label="レイヤー名" autoFocus defaultValue={node.name} onFocus={event => event.target.select()} onClick={event => event.stopPropagation()} onBlur={event => { if (event.target.value !== node.name) apply(() => updateClipLayer(project, node.id, { name: event.target.value })); setRenamingId(null) }} onKeyDown={event => { if (event.nativeEvent.isComposing) return; if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') { event.stopPropagation(); event.currentTarget.value = node.name; setRenamingId(null) } }} /> : <TooltipTarget label={`${clipNodePath(document, node.id)} · ${clipLayerKindLabel[node.kind]}`}>{tooltip => <span {...tooltip} className="clipLayerName" onDoubleClick={event => { event.stopPropagation(); if (!props.disabled && !node.locked) setRenamingId(node.id) }}>{node.name}</span>}</TooltipTarget>}>
        {isFolder && (!collapsed.has(node.id) || reveal.has(node.id)) && renderNodes(node.id, depth + 1)}
      </ClipLayerTreeItem>
    })
  }

  const newLayersDisabled = props.disabled || Boolean(document.nodes.find(node => node.id === parentId)?.locked)
  return <TooltipSuppressionProvider suppressed={dragActive || nativeDragActive}><section ref={panel} className="clipLayerPanel" data-workspace-keyboard-scope="history" data-clip-layer-parent="__root__"
    onDragOver={event => {
      if (!event.dataTransfer.types.includes('Files') || isTauriHost()) return
      event.preventDefault()
      const destination = clipLayerDropAtElement(document, event.target as Element, event.clientY)
      const valid = Boolean(destination && !props.disabled && clipLayerFileDropAllowed(document, destination))
      event.dataTransfer.dropEffect = valid ? 'copy' : 'none'
      setDropTarget(destination ? { ...destination, valid } : null)
    }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(null) }}
    onDrop={event => {
      event.preventDefault(); event.stopPropagation(); setDropTarget(null)
      if (props.disabled || isTauriHost()) return
      const destination = clipLayerDropAtElement(document, event.target as Element, event.clientY)
      if (!destination || !clipLayerFileDropAllowed(document, destination)) return
      const currentDocument = project
      void collectAssetFilesFromDrop(event.dataTransfer).then(files => { if (latestProject.current === currentDocument) props.onFiles(files, destination.parentId, destination.beforeId) }).catch(error => setNotice(String(error)))
    }} onKeyDown={event => {
      if ((event.target as Element).closest('input,select,button,summary')) return
      if (event.key === ' ' && selected) { event.preventDefault(); event.stopPropagation(); if (selected.kind !== 'audio') setPreviewOpen(current => !current) }
      if (event.key === 'F2' && selected && !props.disabled && !selected.locked) { event.preventDefault(); event.stopPropagation(); setRenamingId(selected.id) }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault(); event.stopPropagation()
        const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-clip-layer-id]'))
        const index = Math.max(0, Math.min(rows.length - 1, rows.findIndex(row => row.dataset.clipLayerId === selectedId) + (event.key === 'ArrowDown' ? 1 : -1)))
        const next = document.nodes.find(node => node.id === rows[index]?.dataset.clipLayerId)
        if (next) { select(next); rows[index]?.scrollIntoView?.({ block: 'nearest' }) }
      }
      if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && selected) {
        event.preventDefault(); event.stopPropagation()
        if (selected.kind === 'folder' || selected.kind === 'animation') setCollapsed(current => { const next = new Set(current); if (event.key === 'ArrowLeft') next.add(selected.id); else next.delete(selected.id); return next })
      }
    }} tabIndex={0}>
    <header className="clipPaletteTitle"><strong>レイヤー</strong><TooltipTarget label={selected ? clipNodePath(document, selected.id) : 'レイヤーを選択'}>{tooltip => <span {...tooltip}>{selected?.name ?? ''}</span>}</TooltipTarget>{selected && <details className="clipLayerMenu"><TooltipTarget label="レイヤーメニュー">{tooltip => <summary {...tooltip} aria-label="レイヤーメニュー">≡</summary>}</TooltipTarget><fieldset className="clipLayerProperties" disabled={props.disabled || selected.locked}>
        <label>名前<input aria-label="選択レイヤー名" key={selected.id + selected.name} defaultValue={selected.name} onBlur={event => { if (event.target.value !== selected.name) apply(() => updateClipLayer(project, selected.id, { name: event.target.value })) }} onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur() }} /></label>
        <label>移動先<select aria-label="レイヤーの移動先" value={selected.parentId ?? ''} onChange={event => apply(() => moveClipLayer(project, selected.id, event.target.value || null))}><option value="">最上位</option>{document.nodes.filter(node => node.id !== selected.id && ['folder', 'animation'].includes(node.kind)).map(node => <option key={node.id} value={node.id}>{clipNodePath(document, node.id)}</option>)}</select></label>
        {sortFolder && <fieldset className="clipCelSort" disabled={sortDisabled}>
          <legend>「{sortFolder.name}」のセル名で並べ替え</legend>
          <button type="button" onClick={() => apply(() => sortClipCelsByName(project, sortFolder.id, 'ascending'))}>上から昇順（1→2→10）</button>
          <button type="button" onClick={() => apply(() => sortClipCelsByName(project, sortFolder.id, 'descending'))}>上から降順（10→2→1）</button>
        </fieldset>}
      </fieldset></details>}</header>
    {props.playback && hit?.paperTrack && <div className="clipTimelineControls" aria-label="このコマの工程別素材">
      {tracks.filter(t => t.slot?.paperTrack === hit.paperTrack).map(track => {
        const value = heldClipKey(track.frames,hit.frame-project.logicalSheet.frameOrigin)?.value
        const node = value != null && celByAddress.get(JSON.stringify([track.node.id,value]))
        if (!node) return null
        const label = project.correctionLayers.find(p => p.layerId === track.slot?.correctionLayerId)?.label
        return <button key={track.node.id} title={clipNodePath(document,node.id)} aria-pressed={selectedId===node.id} onClick={()=>select(node)}>{label} {node.name}{track.visible?'':'（非表示）'}</button>
      })}
    </div>}
    {selected && policyMenu===selected.id && <fieldset className="clipAnimationPolicy" disabled={props.disabled}><legend>{selected.name} {selected.animationControl==='camera'?'2Dカメラ':'キーフレーム'}</legend>
      <label>プレビュー<select aria-label="プレビューの適用方法" value={selected.previewPolicy??'document'} onChange={e=>apply(()=>({...project,clipDocument:{...document,nodes:document.nodes.map(n=>n.id===selected.id?{...n,previewPolicy:e.target.value as ClipLayerNode['previewPolicy']}:n)}}))}>
        <option value="document">CLIPの設定に従う</option><option value="apply">常に適用</option><option value="playback">再生時だけ適用</option><option value="ignore">適用しない</option></select></label>
      <label>CLIPに保存する表示設定<select aria-label="CLIPに保存する表示設定" value={selected.writeAnimationEnabled===undefined?'source':String(selected.writeAnimationEnabled)} onChange={e=>apply(()=>({...project,clipDocument:{...document,nodes:document.nodes.map(n=>n.id===selected.id?{...n,writeAnimationEnabled:e.target.value==='source'?undefined:e.target.value==='true'}:n)}}))}><option value="source">読込時（{selected.savedAnimationEnabled==null?'未設定':selected.savedAnimationEnabled?'適用':'非適用'}）</option><option value="true">適用</option><option value="false">非適用</option></select></label>
      <button onClick={()=>setPolicyMenu(null)}>閉じる</button></fieldset>}
    {selectedCel && props.playback && <div className="clipTimelineControls">{[-1,1].map(direction=><button key={direction} onClick={()=>{
      const target=tracks.find(t=>t.node.id===selectedCel.parentId)
      const uses=target?.frames.filter(k=>k.value===selectedCel.name).map(k=>k.frame+project.logicalSheet.frameOrigin)??[]
      const current=props.playback!.store.getSnapshot().frame
      const frame=direction<0?uses.filter(f=>f<current).at(-1):uses.find(f=>f>current)
      if(frame!==undefined)props.playback!.store.publish({cutId:props.activeCutId,frame});else setNotice('この方向に使用箇所はありません。')
    }}>{direction<0?'前の使用箇所':'次の使用箇所'}</button>)}</div>}
    <ClipLayerAppearance key={`${selected?.id}:${selected?.opacity}`} node={selected} disabled={props.disabled} onChange={updates => { if (selected) apply(() => updateClipLayer(project, selected.id, updates)) }} />
    <div className="clipLayerCommandBar" role="toolbar" aria-label="レイヤー操作">
      <TooltipTarget label="新規ラスターレイヤー">{tooltip => <button {...tooltip} type="button" aria-label="新規ラスターレイヤー" disabled={newLayersDisabled} onClick={() => add('raster')}><ClipLayerIcon kind="raster" add /></button>}</TooltipTarget>
      <TooltipTarget label="新規レイヤーフォルダー">{tooltip => <button {...tooltip} type="button" aria-label="新規レイヤーフォルダー" disabled={newLayersDisabled} onClick={() => add('folder')}><ClipLayerIcon kind="folder" add /></button>}</TooltipTarget>
      <TooltipTarget label="新規アニメーションフォルダー">{tooltip => <button {...tooltip} type="button" aria-label="新規アニメーションフォルダー" disabled={newLayersDisabled} onClick={() => add('animation')}><ClipLayerIcon kind="animation" add /></button>}</TooltipTarget>
      <span className="clipCommandDivider" />
      <TooltipTarget label={`画像を追加：${parentId ? clipNodePath(document, parentId) : '最上位'}`}>{tooltip => <button {...tooltip} type="button" className="clipImageImport" disabled={newLayersDisabled} onClick={() => input.current?.click()}><ClipLayerIcon kind="image" />画像を追加…</button>}</TooltipTarget>
      <TooltipTarget label="レイヤーを削除">{tooltip => <button {...tooltip} type="button" className="clipDeleteLayer" aria-label="レイヤーを削除" disabled={props.disabled || !selected || selected.locked} onClick={removeSelected}><ClipLayerIcon kind="trash" /></button>}</TooltipTarget>
    </div>
    <input ref={input} type="file" accept="image/*,.tga" multiple hidden onChange={event => { const beforeId = selected?.id === parentId ? children.get(parentId)?.[0]?.id : selected?.id; props.onFiles(Array.from(event.target.files ?? []), parentId, beforeId); event.target.value = '' }} />
    <div className="clipLayerSearch"><ClipLayerIcon kind="search" /><input aria-label="レイヤーを検索" placeholder="レイヤーを検索" value={search} onChange={event => setSearch(event.target.value)} /><TooltipTarget label="現在のタイムラインで未使用のセルだけを表示">{tooltip => <label {...tooltip}><input type="checkbox" checked={unusedOnly} onChange={event => setUnusedOnly(event.target.checked)} />未使用</label>}</TooltipTarget></div>
    <div className={`clipLayerTree ${dropTarget?.id === null ? dropTarget.valid ? 'clipRootDrop' : 'clipRootDrop clipDropInvalid' : ''}`} role="tree" aria-label="CLIPレイヤーツリー">{renderNodes(null)}</div>
    <p className="clipDropStatus" aria-live="polite">{dropTarget ? `${dropTarget.valid ? '' : '移動・追加不可：'}${dropTarget.id ? document.nodes.find(node => node.id === dropTarget.id)?.name : '最上位'}${dropTarget.placement === 'before' ? ' の上に挿入' : dropTarget.placement === 'after' ? ' の下に挿入' : ' の中へ'}` : `画像の追加先：${parentId ? clipNodePath(document, parentId) : '最上位'}`}</p>
    <div className="clipSheetConnection">
      {selected?.kind === 'audio' && <ClipAudioImport key={`${project.projectId}:${props.activeCutId}:${props.activeSheetRevisionId}:${selected.id}`} project={project} node={selected} activeCutId={props.activeCutId} revisionId={props.activeSheetRevisionId} disabled={props.disabled} onChange={props.onChange} />}
      <div className="clipSheetConnectionTitle"><strong>シートとの対応</strong><label><input type="checkbox" checked={props.filterProcess} onChange={event => props.onFilterProcess(event.target.checked)} />{project.logicalSheet.processTimings ? '工程差を表示' : '登録先工程の素材だけ表示'}</label></div>
      {project.logicalSheet.processTimings && <button type="button" disabled={props.disabled} onClick={() => setProcessSettingsOpen(true)}>グループ設定…</button>}
      {project.logicalSheet.processTimings && props.onOpenCorrespondence && <button type="button" disabled={props.disabled} onClick={props.onOpenCorrespondence}>CLIPとシートの対応…</button>}
      <ClipCelAssignment key={`${selectedId}:${props.selectedHit?.paperTrack}:${props.selectedHit?.frame}:${props.selectedHit?.role}`} project={project} layerId={selectedId ?? undefined} hit={props.selectedHit} onChange={props.onChange} disabled={props.disabled} />
      <details className="clipMappingDetails"><summary>シートとの対応を設定</summary>
        <fieldset className="clipLayerTargets" disabled={props.disabled}>
          <p>フォルダーとセル列の対応を設定します。新規画像の登録先は画面上部で選択します。</p>
          <div className="clipSheetMapping">
            <label>対応する工程<select aria-label="対応する工程" value={mappingProcessId} onChange={event => setMappingProcessId(event.target.value)}>{project.correctionLayers.map(process => <option key={process.layerId} value={process.layerId}>{process.label}</option>)}</select></label>
            <label>セル列<select aria-label="登録先セル列" value={paperTrack} onChange={event => setPaperTrack(event.target.value)}>{project.logicalSheet.paperTracks.map(track => <option key={track.paperTrack} value={track.paperTrack}>{track.label}</option>)}</select></label>
          </div>
          <TooltipTarget label={targetLabel}>{tooltip => <p {...tooltip} className="clipTargetPath">登録先：{targetLabel}</p>}</TooltipTarget>
          <label>セル内フォルダー<input aria-label="セル内の画像登録先" placeholder="例：作監（空欄はセル直下）" value={cellPath} onChange={event => setPathDraft({ slotId: target?.slotId, value: event.target.value })} /></label>
          <button type="button" disabled={selected?.kind !== 'animation'} onClick={() => apply(() => {
            const slot = project.cspTrackSlots.find(item => item.paperTrack === paperTrack && item.correctionLayerId === mappingProcessId)
            if (!slot || !selected) throw new Error('登録先のセル列を選択してください。')
            return setClipTarget(project, slot.slotId, selected.id, cellPath.split('/').map(value => value.trim()).filter(Boolean))
          })}>選択フォルダーを登録先にする</button>
          {target && <button type="button" onClick={() => { if (window.confirm('この工程・列の対応を解除します。シートの番号とCLIPのレイヤーは残ります。')) apply(() => unsetClipTarget(project, target.slotId)) }}>対応を解除</button>}
          <div className="clipLayerTools"><button type="button" onClick={props.onAddColumn}>セル列＋</button>{(['background', 'book', 'memo'] as const).map(kind => <button type="button" key={kind} onClick={() => addGuide(kind)}>{kind === 'background' ? 'BG' : kind === 'book' ? 'BOOK' : 'メモ'}表示＋</button>)}</div>
          <button type="button" onClick={props.onNormalizeNames}>一括リネーム</button>
        </fieldset>
      </details>

    </div>
    {notice && <p role="status" className="clipLayerNotice">{notice}</p>}
    {processSettingsOpen && <ProcessSettingsDialog project={project} onClose={() => setProcessSettingsOpen(false)} onApply={layers => { if (apply(() => updateCorrectionLayers(project, layers))) setProcessSettingsOpen(false) }} />}
    {previewOpen && preview && <AssetFloatingPreview isDragPassthrough={false} payload={preview.payload} notices={preview.notices} rect={previewRect} onRectChange={setPreviewRect} onClose={() => setPreviewOpen(false)} />}
  </section></TooltipSuppressionProvider>
}
