import { useMemo, useState } from 'react'
import { cameraCueCandidates, transferCameraCues, type CutProject } from '@xsheet-remap/core'

export function ClipCameraTransfer({
  project,
  cutId,
  onChange,
  close,
}: {
  project: CutProject
  cutId: string
  onChange: (p: CutProject) => void
  close: () => void
}) {
  const items = useMemo(() => cameraCueCandidates(project, cutId), [project, cutId])
  const [selected, setSelected] = useState(
    () => new Map(items.filter((item) => item.isCamera).map((item) => [item.id, ''])),
  )
  const [error, setError] = useState('')
  return (
    <section className="clipCameraTransfer" aria-label="撮影指示の転記">
      <strong>CAMERA欄に転記</strong>
      {items.length === 0 && <p>このタイムラインに転記できるキーはありません。</p>}
      {items.map((item) => (
        <div key={item.id}>
          <label>
            <input
              type="checkbox"
              checked={selected.has(item.id)}
              onChange={(e) => {
                const next = new Map(selected)
                if (e.target.checked) next.set(item.id, '')
                else next.delete(item.id)
                setSelected(next)
              }}
            />
            {item.label}
          </label>
          <details>
            <summary>{item.path}</summary>
            {item.keys.map((key, i) => (
              <div key={i}>
                {project.logicalSheet.frameOrigin + key.frame}コマ {key.value}
                {item.unit} {key.interpolation}
              </div>
            ))}
          </details>
          {selected.has(item.id) && (
            <input
              aria-label={item.label + 'の指示名'}
              list="clip-camera-labels"
              placeholder={item.label}
              value={selected.get(item.id)}
              onChange={(e) => setSelected(new Map(selected).set(item.id, e.target.value))}
            />
          )}
        </div>
      ))}
      <datalist id="clip-camera-labels">
        {['PAN', 'TU', 'TB', 'FI', 'FO'].map((v) => (
          <option key={v}>{v}</option>
        ))}
      </datalist>
      {error && <p role="alert">{error}</p>}
      <button
        disabled={!selected.size}
        onClick={() => {
          try {
            onChange(transferCameraCues(project, cutId, selected))
            close()
          } catch (e) {
            setError(String(e))
          }
        }}
      >
        転記する
      </button>
      <button onClick={close}>閉じる</button>
    </section>
  )
}
