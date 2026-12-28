import { useState, type ReactNode } from 'react'
import { clamp } from './model.ts'
import { isHex } from './text/schema.ts'

/** 입력 중에는 자유롭게 쓰고, 확정할 때 범위에 맞춘다. */
export function NumberInput(p: { value: number; min: number; max: number; step?: number; label: string; onChange: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft !== null && draft.trim() !== '' && Number.isFinite(+draft)) {
      const v = clamp(+draft, p.min, p.max)
      if (v !== p.value) p.onChange(v)
    }
    setDraft(null)
  }
  return (
    <input
      type="number" aria-label={p.label} min={p.min} max={p.max} step={p.step ?? 1} value={draft ?? p.value}
      onChange={(e) => {
        const v = e.target.value
        setDraft(v)
        if (v.trim() !== '' && +v >= p.min && +v <= p.max) p.onChange(+v)
      }}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  )
}

export function Slider(p: {
  label: string; value: number; min: number; max: number; step?: number; reset?: number; onChange: (v: number) => void
}) {
  return (
    <div className="row slider">
      <span className="lab">{p.label}</span>
      <input type="range" aria-label={p.label} min={p.min} max={p.max} step={p.step ?? 1} value={p.value} onChange={(e) => p.onChange(+e.target.value)} />
      <NumberInput label={`${p.label} 숫자`} value={p.value} min={p.min} max={p.max} step={p.step} onChange={p.onChange} />
      {p.reset !== undefined && (
        <button className="undo" title="기본값으로" aria-label={`${p.label} 기본값으로`} disabled={p.value === p.reset} onClick={() => p.onChange(p.reset!)}>↺</button>
      )}
    </div>
  )
}

export function Seg<T extends string>(p: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={p.label}>
      {p.options.map(([v, l]) => (
        <button key={v} aria-pressed={v === p.value} onClick={() => p.onChange(v)}>{l}</button>
      ))}
    </div>
  )
}

export function HexInput(p: { value: string; label: string; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const norm = (s: string) => {
    let v = s.trim().replace(/^#?/, '#')
    if (/^#[0-9a-f]{3}$/i.test(v)) v = '#' + [...v.slice(1)].map((c) => c + c).join('')
    return v
  }
  return (
    <span className="hex">
      <input type="color" aria-label={`${p.label} 고르기`} value={p.value.toLowerCase()} onChange={(e) => p.onChange(e.target.value.toUpperCase())} />
      <input
        type="text" aria-label={`${p.label} HEX 코드`} value={draft ?? p.value} maxLength={7} spellCheck={false}
        onChange={(e) => {
          setDraft(e.target.value)
          const v = e.target.value.trim().replace(/^#?/, '#')
          if (isHex(v)) p.onChange(v.toUpperCase())
        }}
        onBlur={() => {
          const v = norm(draft ?? '').toUpperCase()
          if (isHex(v) && v !== p.value.toUpperCase()) p.onChange(v)
          setDraft(null)
        }}
      />
    </span>
  )
}

export const Section = (p: { title: string; children: ReactNode; side?: ReactNode }) => (
  <section>
    <h2>{p.title}{p.side}</h2>
    {p.children}
  </section>
)

export const Check = (p: { label: string; value: boolean; onChange: (v: boolean) => void }) => (
  <label className="check"><input type="checkbox" checked={p.value} onChange={(e) => p.onChange(e.target.checked)} />{p.label}</label>
)
