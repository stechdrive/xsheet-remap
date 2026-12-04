import { memo, useCallback, useMemo, useState, useSyncExternalStore } from 'react'
import {
  heldClipKey,
  baseTimingProcessId,
  clipEffectiveCel,
  clipNodePath,
  clipTrackExposures,
  followBaseExposure,
  setTrackExposure,
  type CutProject,
  type SheetTimingRole,
} from '@xsheet-remap/core'
import type { AudioPlayheadStore } from './audioPlayheadStore'

export default function ClipTrackSheet({
  project,
  cutId,
  role,
  store,
  disabled,
  change,
}: {
  project: CutProject
  cutId: string
  role: SheetTimingRole
  store: AudioPlayheadStore
  disabled: boolean
  change: (p: CutProject) => void
}) {
  const doc = project.clipDocument!
  const tracks = useMemo(() => clipTrackExposures(project, cutId, role), [project, cutId, role])
  const time = doc.sourceTimelines?.find((t) => t.id === doc.timelineIds?.[cutId])
  const frame = useSyncExternalStore(store.subscribe, store.getSnapshot).frame
  const origin = project.logicalSheet.frameOrigin
  const [first, end] = useMemo(() => {
    let low = -project.logicalSheet.workRange.preRollFrames
    let high = project.logicalSheet.durationFrames + project.logicalSheet.workRange.postRollFrames - 1
    for (const track of tracks) {
      low = Math.min(low, track.frames[0]?.frame ?? 0)
      high = Math.max(high, track.frames.at(-1)?.frame ?? 0)
    }
    for (const track of time?.motionTracks ?? [])
      for (const clip of track.clips)
        for (const curve of clip.curves) {
          low = Math.min(low, Math.floor(curve.keys[0]?.frame ?? 0))
          high = Math.max(high, Math.ceil(curve.keys.at(-1)?.frame ?? 0))
        }
    return [origin + low, origin + high]
  }, [origin, project.logicalSheet, tracks, time])
  const start = Math.max(first, first + Math.floor((frame - first) / 24) * 24)
  const [column, setColumn] = useState(''),
    [error, setError] = useState(''),
    [hidden, setHidden] = useState<Set<string>>(new Set())
  const [columnPage, setColumnPage] = useState(0)
  const active = tracks.find((t) => t.node.id === column),
    current = heldClipKey(active?.frames, frame - origin)
  const allColumns = useMemo(() => {
    const anim = new Map(tracks.map((t) => [t.node.id, t]))
    const motions = new Map<string, Set<number>>()
    for (const track of time?.motionTracks ?? []) {
      const frames = motions.get(track.layerId) ?? new Set<number>()
      for (const clip of track.clips)
        for (const curve of clip.curves)
          for (const key of curve.keys) {
            if (key.frame >= clip.start && key.frame < clip.end) frames.add(Math.floor(key.frame))
          }
      motions.set(track.layerId, frames)
    }
    const children = new Map<string | null, typeof doc.nodes>()
    for (const node of doc.nodes) {
      const list = children.get(node.parentId) ?? []
      list.push(node)
      children.set(node.parentId, list)
    }
    const ordered: typeof doc.nodes = []
    function visit(parent: string | null, inCel = false) {
      for (const node of [...(children.get(parent) ?? [])].reverse()) {
        if (!inCel || anim.has(node.id) || motions.has(node.id)) ordered.push(node)
        visit(node.id, inCel || node.kind === 'animation')
      }
    }
    visit(null)
    return ordered.map((node) => ({
      node,
      anim: anim.get(node.id),
      motion: motions.get(node.id),
      path: clipNodePath(doc, node.id),
    }))
  }, [doc, tracks, time])
  const labels = useMemo(
    () => new Map(time?.tracks.map((t) => [t.layerId, new Map(t.labels?.map((k) => [k.frame, k.kind]))])),
    [time],
  )
  const columns = useMemo(() => {
    if (!hidden.size) return allColumns
    const parents = new Map(doc.nodes.map((n) => [n.id, n.parentId]))
    return allColumns.filter((c) => {
      for (let parent = c.node.parentId; parent; parent = parents.get(parent) ?? null)
        if (hidden.has(parent)) return false
      return true
    })
  }, [allColumns, doc.nodes, hidden])
  const offset = Math.min(columnPage, Math.max(0, Math.ceil(columns.length / 24) - 1))
  const visible = useMemo(() => columns.slice(offset * 24, offset * 24 + 24), [columns, offset])
  const rows = useMemo(() => Array.from({ length: Math.max(0, Math.min(24, end - start + 1)) }, (_, i) => {
    const f = start + i
    const rel = f - origin
    const cells = visible.map(({ node, anim, motion, path }) => {
      const key = heldClipKey(anim?.frames, rel)
      const label = labels.get(node.id)?.get(rel)
      const fixed = !anim && !motion?.size && i === 0 && !['folder', 'animation', 'audio', 'video'].includes(node.kind)
      const text = [
        key ? (key.frame === rel ? (key.value ?? '×') : '│') : '',
        label === 'inbetween' ? '○' : label === 'reverse' ? '●' : '',
        motion?.has(rel) ? '◆' : '',
        fixed ? '固定' : '',
      ].join('')
      return { id: node.id, title: path + ' ' + f + 'コマ', text }
    })
    return { frame: f, cells }
  }), [end, start, origin, visible, labels])
  const selectCell = useCallback((id: string, f: number) => {
    setColumn(id)
    store.publish({ cutId, frame: f })
  }, [store, cutId])
  const celOptions = useMemo(() => active && doc.nodes
    .filter(n => n.parentId === active.node.id && clipEffectiveCel(doc, active.node.id, n.name)?.id === n.id)
    .map(n => <option key={n.id}>{n.name}</option>), [active, doc])
  const execute = (f: () => CutProject) => {
    try {
      change(f())
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const seek = (n: number) => store.publish({ cutId, frame: Math.max(first, Math.min(end, n)) })
  return (
    <section className="clipTrackSheet" aria-label="全トラックXシート">
      <div className="clipTimelineControls">
        <button onClick={() => seek(start - 24)} disabled={start <= first}>
          前の24コマ
        </button>
        <button onClick={() => seek(start + 24)} disabled={start + 24 > end}>
          次の24コマ
        </button>
        {columns.length > 24 && (
          <>
            <button disabled={!offset} onClick={() => setColumnPage(offset - 1)}>
              前の列
            </button>
            <button disabled={offset * 24 + 24 >= columns.length} onClick={() => setColumnPage(offset + 1)}>
              次の列
            </button>
          </>
        )}
        {hidden.size > 0 && <button onClick={() => setHidden(new Set())}>全展開</button>}
      </div>
      <div className="clipTracksScroll">
        <table>
          <thead>
            <tr>
              <th>コマ</th>
              {visible.map((c) => (
                <th key={c.node.id}>
                  {c.path}
                  {c.node.kind === 'folder' && (
                    <button
                      aria-label={c.path + 'の開閉'}
                      onClick={() => {
                        const s = new Set(hidden)
                        if (!s.delete(c.node.id)) s.add(c.node.id)
                        setHidden(s)
                      }}
                    >
                      {hidden.has(c.node.id) ? '＋' : '−'}
                    </button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <TrackRow key={row.frame} row={row} current={row.frame === frame}
                column={column} select={selectCell} />
            ))}
          </tbody>
        </table>
      </div>
      {active && (
        <fieldset disabled={disabled}>
          <legend>
            {clipNodePath(doc, active.node.id)} {frame}コマ
          </legend>
          <label>
            セル指定
            <select
              value={current?.value ?? ''}
              onChange={(e) =>
                execute(() =>
                  setTrackExposure(project, cutId, active.node.id, role, frame - origin, e.target.value || null),
                )
              }
            >
              <option value="">×</option>
              {celOptions}
            </select>
          </label>
          <button
            onClick={() =>
              execute(() =>
                setTrackExposure(project, cutId, active.node.id, role, frame - origin, current?.value ?? null),
              )
            }
          >
            現在のセルを打ち直す
          </button>
          <button
            disabled={current?.frame !== frame - origin}
            onClick={() =>
              execute(() => setTrackExposure(project, cutId, active.node.id, role, frame - origin, undefined))
            }
          >
            このコマの指定を削除
          </button>
          {project.logicalSheet.processTimings &&
            active.slot?.correctionLayerId &&
            active.slot.correctionLayerId !== baseTimingProcessId(project) &&
            [true, false].map((enabled) => (
              <button
                key={String(enabled)}
                onClick={() =>
                  execute(() =>
                    followBaseExposure(
                      project,
                      active.slot!.correctionLayerId!,
                      active.slot!.paperTrack,
                      role,
                      frame,
                      enabled,
                    ),
                  )
                }
              >
                {enabled ? '基準に追従' : '追従を解除'}
              </button>
            ))}
        </fieldset>
      )}
      {time?.tracks.find((t) => t.layerId === column)?.error && (
        <p role="status">{time.tracks.find((t) => t.layerId === column)?.error}</p>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}

// The current and previous rows are the only ones whose state changes on a clock tick.
const TrackRow = memo(function TrackRow({ row, current, column, select }: {
  row: { frame: number; cells: { id: string; title: string; text: string }[] }
  current: boolean
  column: string
  select: (id: string, frame: number) => void
}) {
  return (
    <tr aria-current={current ? 'step' : undefined}>
      <th>{row.frame}</th>
      {row.cells.map(cell => (
        <td key={cell.id}>
          <button aria-pressed={current && column === cell.id} title={cell.title}
            onClick={() => select(cell.id, row.frame)}>{cell.text}</button>
        </td>
      ))}
    </tr>
  )
})
