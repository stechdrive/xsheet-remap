import type { CellBinding, CutProject, PaperTrackName, SheetTimingRole, TimelineEvent, TimingEnclosure, TimingKey, TimingSpecialMarker } from './types'
import { nextId, withoutUndefined } from './core-utils'
import { keyInActiveProcess, selectTimingProcess } from './process-timing'
import { inheritTimingEnclosure, inheritTimingEnclosuresForKeys } from './linked-timing-enclosures'
import { clearTimingReferenceAt } from './timing-reference'
import { registerTimingChange, replaceTimingEvent, timingKeyIndex } from './timing-index'
import { DEFAULT_EXPORT_TIMING_ROLE, DEFAULT_SHEET_TIMING_ROLE } from './project-constants'
import { assetFileBaseName, defaultCspCellName, ensurePaperTrack, isSpecialTimingKeyId, nextDisplayLabel, normalizeTimingKeyDisplayLabel, sameEventTarget, sequenceCspCellName, sheetTimingRoleForKey, timingEventValueKindForKeyId, timingSpecialMarkerKeyId, uniqueCspCellNameForSlot } from './project-shared'

export function createKey(
  project: CutProject,
  paperTrack: PaperTrackName,
  displayLabel?: string,
  createdFrom: TimingKey['createdFrom'] = 'manual',
  paperToken?: string,
  sheetRole: SheetTimingRole | null = DEFAULT_SHEET_TIMING_ROLE,
): { project: CutProject; key: TimingKey } {
  ensurePaperTrack(project, paperTrack)
  const resolvedSheetRole = sheetRole ?? DEFAULT_SHEET_TIMING_ROLE
  const label = displayLabel?.trim() || nextDisplayLabel(project, paperTrack, resolvedSheetRole)
  const existing = findTimingKeyByDisplayLabel(project, paperTrack, label, resolvedSheetRole)
  if (existing) return { project, key: existing }
  const key: TimingKey = {
    keyId: nextId('key', project.logicalSheet.keys.map(item => item.keyId)),
    ...(project.logicalSheet.processTimings ? { processId: project.logicalSheet.processTimings.activeProcessId } : {}),
    paperTrack,
    ...(sheetRole ? { sheetRole } : {}),
    displayLabel: label,
    paperToken,
    createdFrom,
  }
  return {
    project: {
      ...project,
      logicalSheet: {
        ...project.logicalSheet,
        keys: [...project.logicalSheet.keys, key],
      },
    },
    key,
  }
}

export function findTimingKeyByDisplayLabel(
  project: CutProject,
  paperTrack: PaperTrackName,
  displayLabel: string,
  sheetRole: SheetTimingRole = DEFAULT_SHEET_TIMING_ROLE,
): TimingKey | null {
  const label = normalizeTimingKeyDisplayLabel(displayLabel)
  if (!label) return null
  return project.logicalSheet.keys.find(key =>
    keyInActiveProcess(project, key) && key.paperTrack === paperTrack
    && sheetTimingRoleForKey(key) === sheetRole
    && normalizeTimingKeyDisplayLabel(key.displayLabel) === label
  ) ?? null
}

export function setEvent(
  project: CutProject,
  paperTrack: PaperTrackName,
  frame: number,
  keyId: string,
  sheetRole: SheetTimingRole = DEFAULT_SHEET_TIMING_ROLE,
  options: { fontSizePx?: number; fontSizeMode?: TimelineEvent['fontSizeMode']; source?: TimelineEvent['source']; defaultEnclosure?: TimingEnclosure; enclosure?: TimingEnclosure } = {},
): CutProject {
  ensurePaperTrack(project, paperTrack)
  if (!isSpecialTimingKeyId(keyId)) {
    const key = timingKeyIndex(project.logicalSheet.keys).get(keyId)
    if (!key) throw new Error(`key not found: ${keyId}`)
    if (!keyInActiveProcess(project, key)) throw new Error('別工程のセル指定は編集できません。工程を切り替えてください。')
    if (key.paperTrack !== paperTrack) throw new Error(`key ${keyId} does not belong to paperTrack ${paperTrack}`)
    if (sheetTimingRoleForKey(key) !== sheetRole) throw new Error(`key ${keyId} does not belong to ${sheetRole}`)
  }
  const event: TimelineEvent = {
    eventId: nextId('event', project.logicalSheet.events.map(item => item.eventId)),
    paperTrack,
    sheetRole,
    frame,
    keyId,
    valueKind: timingEventValueKindForKeyId(keyId),
    ...(typeof options.fontSizePx === 'number' && Number.isFinite(options.fontSizePx) ? { fontSizePx: options.fontSizePx } : {}),
    ...(options.fontSizeMode ? { fontSizeMode: options.fontSizeMode } : {}),
    source: options.source ?? 'manual',
  }
  const events = replaceTimingEvent(project.logicalSheet.events, event)
  registerTimingChange(project.logicalSheet.events, events, {
    role: sheetRole, paperTrack, frameStart: frame, frameEnd: frame,
    eventIds: [...project.logicalSheet.events.filter(item => sameEventTarget(item, paperTrack, frame, sheetRole)).map(item => item.eventId), event.eventId],
  }, event)
  return inheritTimingEnclosure(project, { ...project, logicalSheet: { ...project.logicalSheet, events } }, event, options)
}

export function setTimingSpecialEvent(
  project: CutProject,
  paperTrack: PaperTrackName,
  frame: number,
  marker: TimingSpecialMarker,
  sheetRole: SheetTimingRole = DEFAULT_SHEET_TIMING_ROLE,
  options: { fontSizePx?: number; fontSizeMode?: TimelineEvent['fontSizeMode']; source?: TimelineEvent['source'] } = {},
): CutProject {
  return setEvent(project, paperTrack, frame, timingSpecialMarkerKeyId(marker), sheetRole, options)
}

export function clearEvent(
  project: CutProject,
  paperTrack: PaperTrackName,
  frame: number,
  sheetRole: SheetTimingRole = DEFAULT_SHEET_TIMING_ROLE,
): CutProject {
  const events = project.logicalSheet.events.filter(item => !sameEventTarget(item, paperTrack, frame, sheetRole))
  const marked = project.logicalSheet.referenceMarks?.some(mark => mark.frame === frame && mark.paperTrack === paperTrack && mark.sheetRole === sheetRole)
  const cleared = marked ? clearTimingReferenceAt(project, paperTrack, frame, sheetRole) : project
  if (events.length === project.logicalSheet.events.length) return cleared
  registerTimingChange(project.logicalSheet.events, events, {
    role: sheetRole, paperTrack, frameStart: frame, frameEnd: frame,
    eventIds: project.logicalSheet.events.filter(item => sameEventTarget(item, paperTrack, frame, sheetRole)).map(item => item.eventId),
  })
  return {
    ...project,
    logicalSheet: {
      ...cleared.logicalSheet,
      events,
    },
  }
}

export function createOrSetEvent(
  project: CutProject,
  paperTrack: PaperTrackName,
  frame: number,
  sheetRole: SheetTimingRole = DEFAULT_SHEET_TIMING_ROLE,
): { project: CutProject; key: TimingKey } {
  const created = createKey(project, paperTrack, undefined, 'manual', undefined, sheetRole)
  const withEvent = setEvent(created.project, paperTrack, frame, created.key.keyId, sheetRole)
  return { project: ensureDefaultBindingsForKey(withEvent, created.key.keyId), key: created.key }
}

export type CreateRecognizedEventStatus = 'created' | 'already-present' | 'conflict'

export function createRecognizedEvent(
  project: CutProject,
  paperTrack: PaperTrackName,
  frame: number,
  sheetRole: SheetTimingRole,
  displayLabel: string,
): { project: CutProject; key: TimingKey | null; status: CreateRecognizedEventStatus } {
  const normalizedLabel = normalizeTimingKeyDisplayLabel(displayLabel)
  if (!normalizedLabel) return { project, key: null, status: 'conflict' }

  const existingEvent = project.logicalSheet.events.find(event => sameEventTarget(event, paperTrack, frame, sheetRole))
  if (existingEvent) {
    const existingKey = project.logicalSheet.keys.find(key => key.keyId === existingEvent.keyId) ?? null
    const matches = existingKey
      && normalizeTimingKeyDisplayLabel(existingKey.displayLabel) === normalizedLabel
    return {
      project,
      key: matches ? existingKey : null,
      status: matches ? 'already-present' : 'conflict',
    }
  }

  const created = createKey(project, paperTrack, displayLabel, 'recognition', undefined, sheetRole)
  const withEvent = setEvent(created.project, paperTrack, frame, created.key.keyId, sheetRole, { source: 'recognition' })
  return {
    project: ensureDefaultBindingsForKey(withEvent, created.key.keyId),
    key: created.key,
    status: 'created',
  }
}

export function upsertBinding(
  project: CutProject,
  input: {
    slotId: string
    keyId: string
    cspCellName?: string
    assetId?: string
    materialState?: CellBinding['materialState']
  },
): CutProject {
  const slot = project.cspTrackSlots.find(item => item.slotId === input.slotId)
  if (!slot) throw new Error(`slot not found: ${input.slotId}`)
  const key = project.logicalSheet.keys.find(item => item.keyId === input.keyId)
  if (!key) throw new Error(`key not found: ${input.keyId}`)
  if (project.logicalSheet.processTimings && key.processId !== slot.correctionLayerId) throw new Error('別グループのセルを同じキーに登録できません。')
  const existing = project.bindings.find(item => item.slotId === input.slotId && item.keyId === input.keyId)
  const cspCellName = input.cspCellName ?? existing?.cspCellName ?? defaultCspCellName(key.displayLabel, slot.paperTrack)
  const materialState = input.materialState ?? (input.assetId || existing?.assetId ? 'assigned' : existing?.materialState ?? 'unassigned')
  const binding: CellBinding = {
    bindingId: existing?.bindingId ?? nextId('binding', project.bindings.map(item => item.bindingId)),
    slotId: input.slotId,
    keyId: input.keyId,
    cspCellName,
    assetId: input.assetId ?? existing?.assetId,
    ...(existing?.clipLayerId ? { clipLayerId: existing.clipLayerId } : {}),
    materialState,
  }
  return {
    ...project,
    bindings: [...project.bindings.filter(item => item.bindingId !== binding.bindingId), binding].sort((a, b) =>
      a.slotId.localeCompare(b.slotId) || a.keyId.localeCompare(b.keyId),
    ),
  }
}

export interface RegisterAssetsToCspTrackResult {
  project: CutProject
  addedKeyIds: string[]
  duplicateKeyIds: string[]
  missingAssetIds: string[]
}

export interface CreateUnplacedCspCardResult {
  project: CutProject
  key: TimingKey
  binding: CellBinding
}

export function suggestUnplacedCspCellName(
  project: CutProject,
  slotId: string,
  sheetRole: SheetTimingRole = DEFAULT_EXPORT_TIMING_ROLE,
): string {
  const slot = project.cspTrackSlots.find(item => item.slotId === slotId)
  if (!slot) throw new Error(`slot not found: ${slotId}`)
  let sequenceIndex = project.logicalSheet.keys.filter(key =>
    key.paperTrack === slot.paperTrack && sheetTimingRoleForKey(key) === sheetRole,
  ).length + 1
  const sequencePadding = Math.max(2, String(sequenceIndex).length)
  const usedNames = new Set(project.bindings
    .filter(binding => binding.slotId === slotId)
    .map(binding => binding.cspCellName.trim().toLocaleLowerCase()))
  let candidate = sequenceCspCellName(project, slot.paperTrack, slot.correctionLayerId, sequenceIndex, sequencePadding)
  while (usedNames.has(candidate.toLocaleLowerCase())) {
    sequenceIndex += 1
    candidate = sequenceCspCellName(project, slot.paperTrack, slot.correctionLayerId, sequenceIndex, Math.max(2, String(sequenceIndex).length))
  }
  return candidate
}

export function createUnplacedCspCard(
  project: CutProject,
  input: { slotId: string; cspCellName?: string; sheetRole?: SheetTimingRole },
): CreateUnplacedCspCardResult {
  const slot = project.cspTrackSlots.find(item => item.slotId === input.slotId)
  if (!slot) throw new Error(`slot not found: ${input.slotId}`)
  const sheetRole = input.sheetRole ?? DEFAULT_EXPORT_TIMING_ROLE
  const cspCellName = input.cspCellName?.trim() || suggestUnplacedCspCellName(project, slot.slotId, sheetRole)
  const duplicate = project.bindings.some(binding =>
    binding.slotId === slot.slotId && binding.cspCellName.trim().toLocaleLowerCase() === cspCellName.toLocaleLowerCase(),
  )
  if (duplicate) throw new Error(`CSP cell name already exists in slot ${slot.slotId}: ${cspCellName}`)

  const created = createKey(selectTimingProcess(project, slot.correctionLayerId ?? ''), slot.paperTrack, undefined, 'manual', undefined, input.sheetRole ?? null)
  const withoutSheetLabel = updateKey(created.project, created.key.keyId, { displayLabel: '', paperToken: '' })
  const withBinding = upsertBinding(withoutSheetLabel, {
    slotId: slot.slotId,
    keyId: created.key.keyId,
    cspCellName,
    materialState: 'unassigned',
  })
  return {
    project: withBinding,
    key: withBinding.logicalSheet.keys.find(key => key.keyId === created.key.keyId)!,
    binding: withBinding.bindings.find(binding => binding.slotId === slot.slotId && binding.keyId === created.key.keyId)!,
  }
}

export function registerAssetsToCspTrack(
  project: CutProject,
  input: { slotId: string; assetIds: string[]; sheetRole?: SheetTimingRole },
): RegisterAssetsToCspTrackResult {
  const slot = project.cspTrackSlots.find(item => item.slotId === input.slotId)
  if (!slot) throw new Error(`slot not found: ${input.slotId}`)

  const requestedAssetIds = Array.from(new Set(input.assetIds.filter(Boolean)))
  const addedKeyIds: string[] = []
  const duplicateKeyIds: string[] = []
  const missingAssetIds: string[] = []
  let next = selectTimingProcess(project, slot.correctionLayerId ?? '')

  for (const assetId of requestedAssetIds) {
    const asset = next.assets.find(item => item.assetId === assetId)
    if (!asset) {
      missingAssetIds.push(assetId)
      continue
    }

    const duplicate = next.bindings.find(binding => binding.slotId === slot.slotId && binding.assetId === assetId)
    if (duplicate) {
      duplicateKeyIds.push(duplicate.keyId)
      continue
    }

    const created = createKey(next, slot.paperTrack, undefined, 'asset-drop', undefined, input.sheetRole ?? null)
    next = updateKey(created.project, created.key.keyId, { displayLabel: '', paperToken: '' })

    const desiredCspCellName = assetFileBaseName(asset) || defaultCspCellName(created.key.displayLabel, slot.paperTrack)
    const cspCellName = uniqueCspCellNameForSlot(next, slot.slotId, desiredCspCellName)
    next = upsertBinding(next, {
      slotId: slot.slotId,
      keyId: created.key.keyId,
      assetId,
      cspCellName,
      materialState: 'assigned',
    })
    addedKeyIds.push(created.key.keyId)
  }

  return { project: next, addedKeyIds, duplicateKeyIds, missingAssetIds }
}

export function moveBindingToCorrectionLayer(
  project: CutProject,
  input: {
    keyId: string
    sourceSlotId: string
    targetCorrectionLayerId: string
    overwrite?: boolean
  },
): CutProject {
  if (project.logicalSheet.processTimings) throw new Error('工程別タイミングでは、移動先グループへ切り替えてセルを登録してください。')
  const sourceBinding = project.bindings.find(binding => binding.keyId === input.keyId && binding.slotId === input.sourceSlotId)
  if (!sourceBinding) throw new Error(`binding not found: ${input.sourceSlotId} / ${input.keyId}`)
  const sourceSlot = project.cspTrackSlots.find(slot => slot.slotId === input.sourceSlotId)
  if (!sourceSlot) throw new Error(`slot not found: ${input.sourceSlotId}`)
  const targetSlot = project.cspTrackSlots.find(slot =>
    slot.paperTrack === sourceSlot.paperTrack
    && slot.correctionLayerId === input.targetCorrectionLayerId,
  )
  if (!targetSlot) throw new Error(`target slot not found: ${sourceSlot.paperTrack} / ${input.targetCorrectionLayerId}`)
  if (targetSlot.slotId === sourceSlot.slotId) return project

  const existingTargetBinding = project.bindings.find(binding => binding.keyId === input.keyId && binding.slotId === targetSlot.slotId)
  if (existingTargetBinding && !input.overwrite) {
    throw new Error(`target binding already exists: ${targetSlot.slotId} / ${input.keyId}`)
  }

  const withoutSourceAndTarget: CutProject = {
    ...project,
    bindings: project.bindings.filter(binding =>
      binding.bindingId !== sourceBinding.bindingId
      && binding.bindingId !== existingTargetBinding?.bindingId,
    ),
  }
  return upsertBinding(withoutSourceAndTarget, {
    slotId: targetSlot.slotId,
    keyId: sourceBinding.keyId,
    cspCellName: sourceBinding.cspCellName,
    assetId: sourceBinding.assetId,
    materialState: sourceBinding.materialState,
  })
}

export function ensureDefaultBindingsForKey(project: CutProject, keyId: string): CutProject {
  const key = project.logicalSheet.keys.find(item => item.keyId === keyId)
  if (!key) throw new Error(`key not found: ${keyId}`)
  return project
}

export function updateKey(project: CutProject, keyId: string, updates: { displayLabel?: string; paperToken?: string; sheetRole?: SheetTimingRole }): CutProject {
  const key = project.logicalSheet.keys.find(item => item.keyId === keyId)
  if (!key) throw new Error(`key not found: ${keyId}`)
  if (updates.displayLabel !== undefined) {
    const duplicate = findTimingKeyByDisplayLabel(selectTimingProcess(project, key.processId ?? ''), key.paperTrack, updates.displayLabel, updates.sheetRole ?? sheetTimingRoleForKey(key))
    if (duplicate && duplicate.keyId !== keyId) {
      throw new Error(`displayLabel already exists in ${key.paperTrack}: ${updates.displayLabel}`)
    }
  }
  const cleanUpdates = withoutUndefined(updates)
  const renamed = { ...key, ...cleanUpdates }
  const nextKeys = project.logicalSheet.keys.map(item => item.keyId === keyId ? renamed : item)
  let next: CutProject = { ...project, logicalSheet: { ...project.logicalSheet, keys: nextKeys } }
  if (updates.displayLabel) {
    for (const slot of next.cspTrackSlots.filter(item => item.paperTrack === key.paperTrack)) {
      const binding = next.bindings.find(item => item.slotId === slot.slotId && item.keyId === keyId)
      if (binding && !binding.clipLayerId && binding.cspCellName === defaultCspCellName(key.displayLabel, slot.paperTrack)) {
        next = upsertBinding(next, {
          slotId: slot.slotId,
          keyId,
          cspCellName: defaultCspCellName(updates.displayLabel, slot.paperTrack),
          materialState: binding?.materialState ?? 'unassigned',
          assetId: binding?.assetId,
        })
      }
    }
  }
  return key.displayLabel !== renamed.displayLabel || sheetTimingRoleForKey(key) !== sheetTimingRoleForKey(renamed)
    ? inheritTimingEnclosuresForKeys(next, [renamed]) : next
}
