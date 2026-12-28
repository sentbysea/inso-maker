import type { EditorView } from 'prosemirror-view'
import { useEffect, useRef, useState } from 'react'
import { InkEditor, revealCaret } from './text/InkEditor.tsx'
import { clamp } from './model.ts'
import { cropSize, photoRect, type Geometry } from './render/layout.ts'
import type { DocJSON, PhotoEdit, Project } from './types.ts'

export type Which = 'body' | 'source'

interface Props {
  project: Project
  img: ImageData | null
  geom: Geometry | null
  busy: boolean
  editing: Which | null
  onEditing: (w: Which) => void
  onExit: () => void
  onView: (w: Which, v: EditorView | null) => void
  onSelect: () => void
  onDoc: (w: Which, d: DocJSON) => void
  onEdit: (e: Partial<PhotoEdit>) => void
  onPick: () => void
}

export function Stage(p: Props) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [zoom, setZoom] = useState<number | 'fit'>('fit')
  const [size, setSize] = useState({ w: 0, h: 0 })
  const { project, geom, img } = p
  const L = project.layout

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(box.current!)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    const c = canvas.current
    if (!c || !img) return
    c.width = img.width; c.height = img.height
    c.getContext('2d')!.putImageData(img, 0, 0)
  }, [img])

  const outW = L.outWidth || L.width
  const totalH = geom ? geom.totalH * (L.width / geom.width) : 200
  const outH = (totalH * outW) / L.width + (project.photo ? 0 : 90)
  // 폰에서는 대사를 누르면 폭에 맞춰 키워 글자를 알아보기 쉽게 한다.
  const byWidth = !!p.editing && size.w < 520
  const pad = size.w < 520 ? 16 : 24
  const fit = size.w ? clamp(byWidth ? (size.w - pad) / outW : Math.min((size.w - pad) / outW, (size.h - pad) / outH), 0.1, 1.6) : 1
  const z = zoom === 'fit' ? fit : zoom
  const k = (z * outW) / L.width // 배치 좌표 → 화면
  const step = (d: number) => setZoom(clamp(Math.round((z + d) * 100) / 100, 0.1, 6))
  // 정수 배율에서는 픽셀을 흐리지 않고 그대로 보여 준다.
  const crisp = Number.isInteger(z * devicePixelRatio)

  useEffect(() => { if (p.editing) revealCaret() }, [p.editing, k, size.h])

  const zoomRef = useRef(step)
  useEffect(() => { zoomRef.current = step })
  useEffect(() => {
    const el = box.current!
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      zoomRef.current(e.deltaY < 0 ? 0.1 : -0.1)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])

  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (project.edit.fit !== 'crop' || !geom) return
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    const cropped = cropSize(project)
    const r = photoRect(cropped.w, cropped.h, L.width, geom.photoH, project.edit)
    const { clientX: x0, clientY: y0 } = e
    const { panX, panY } = project.edit
    const move = (m: PointerEvent) => {
      const mv = (d: number, over: number, from: number) => (over > 0.5 ? clamp(from + (d / k) * (2 / over), -1, 1) : from)
      p.onEdit({ panX: mv(m.clientX - x0, r.w - L.width, panX), panY: mv(m.clientY - y0, r.h - geom.photoH, panY) })
    }
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up) }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }

  const inner = L.width - L.padL - L.padR
  const editor = (w: Which, top: number) => (
    <div className="slot" style={{ left: L.padL, top, width: inner }}>
      {isEmpty(project[w]) && p.editing !== w && (
        <span className="hint" style={{ textAlign: project[w].attrs.align }}>{w === 'body' ? '여기를 눌러 대사 쓰기' : '출처'}</span>
      )}
      <InkEditor
        doc={project[w]} label={w === 'body' ? '대사' : '출처'}
        onView={(v) => p.onView(w, v)} onChange={(d) => p.onDoc(w, d)} onSelect={p.onSelect}
        onFocus={() => p.onEditing(w)} onExit={p.onExit}
      />
    </div>
  )

  return (
    <div className="stage">
      <div className="scroll" ref={box}>
        <div className="paper" data-keep-edit style={{ width: L.width * k }}>
          {!project.photo && (
            <button className="drop" onClick={p.onPick}>사진 넣기<small>끌어다 놓기 · Ctrl+V</small></button>
          )}
          <div className={'sheet' + (p.editing ? ' editing' : '')} style={{ height: totalH * k }}>
            <canvas ref={canvas} data-testid="result" style={{ imageRendering: crisp ? 'pixelated' : 'auto' }} />
            {geom && (
              <div className="over" style={{ width: L.width, height: totalH, transform: `scale(${k})` }}>
                {geom.photoH > 0 && (
                  <div className={'photo ' + project.edit.fit} style={{ height: geom.photoH }} onPointerDown={drag} />
                )}
                <div className="cover" style={{ top: geom.photoH, background: L.bg }} />
                {editor('body', geom.bodyY)}
                {L.showSource && editor('source', geom.sourceY)}
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="zoombar">
        <span className="px">{img ? `${img.width} × ${img.height}px` : ''}{p.busy ? ' · 굽는 중' : ''}</span>
        {p.editing && <button className="done" onClick={p.onExit}>결과 보기</button>}
        <button className="wide" aria-label="축소" onClick={() => step(-0.1)}>−</button>
        <output className="wide">{Math.round(z * 100)}%</output>
        <button className="wide" aria-label="확대" onClick={() => step(0.1)}>+</button>
        <button aria-pressed={zoom === 'fit'} onClick={() => setZoom('fit')}>맞춤</button>
        <button aria-pressed={zoom === 1} onClick={() => setZoom(1)}>100%</button>
      </div>
    </div>
  )
}

const isEmpty = (d: DocJSON) => d.content.every((c) => !(c as { content?: unknown[] }).content?.length)
