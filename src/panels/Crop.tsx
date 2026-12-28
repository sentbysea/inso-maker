import { useEffect, useRef, useState } from 'react'
import { clamp } from '../model.ts'
import { decodePhoto } from '../render/pipeline.ts'
import type { PhotoEdit, Project } from '../types.ts'
import { Seg } from '../ui.tsx'

type Box = { x: number; y: number; w: number; h: number }
type Ratio = 'free' | '1' | '1.3333' | '1.5' | '1.7778'
const RATIOS: [Ratio, string][] = [['free', '자유'], ['1', '1:1'], ['1.3333', '4:3'], ['1.5', '3:2'], ['1.7778', '16:9']]
const HANDLES = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]
const FULL: Box = { x: 0, y: 0, w: 1, h: 1 }

/** 원본 위에서 자를 부분을 고른다. 좌표는 원본에 대한 비율(0~1)이고 원본 파일은 그대로 둔다. */
export function Crop({ project, onApply, onClose }: { project: Project; onApply: (e: Partial<PhotoEdit>) => void; onClose: () => void }) {
  const { edit: e, photo, photoW: W, photoH: H } = project
  const dlg = useRef<HTMLDialogElement>(null)
  const area = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [box, setBox] = useState<Box>({ x: e.cropX, y: e.cropY, w: e.cropW, h: e.cropH })
  const [ratio, setRatio] = useState<Ratio>('free')
  // 화면 비율 r 을 0~1 좌표계의 비율로 바꾼다.
  const unit = ratio === 'free' ? 0 : (+ratio * H) / W

  useEffect(() => {
    dlg.current!.showModal()
    void decodePhoto(photo!).then((src) => {
      const c = canvas.current
      if (!c) return
      const k = Math.min(1, 1200 / Math.max(src.width, src.height))
      c.width = Math.round(src.width * k); c.height = Math.round(src.height * k)
      c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height)
    })
  }, [photo])

  const pickRatio = (r: Ratio) => {
    setRatio(r)
    if (r === 'free') return
    const u = (+r * H) / W
    const w = Math.min(1, u), h = w / u
    setBox({ w, h, x: clamp(box.x + box.w / 2 - w / 2, 0, 1 - w), y: clamp(box.y + box.h / 2 - h / 2, 0, 1 - h) })
  }

  const drag = (ev: React.PointerEvent, hx: number, hy: number) => {
    ev.preventDefault(); ev.stopPropagation()
    const el = ev.currentTarget as HTMLElement
    el.setPointerCapture(ev.pointerId)
    const r = area.current!.getBoundingClientRect()
    const b = box, x0 = ev.clientX, y0 = ev.clientY
    const minW = Math.min(1, 24 / r.width), minH = Math.min(1, 24 / r.height)
    const move = (m: PointerEvent) => {
      const dx = (m.clientX - x0) / r.width, dy = (m.clientY - y0) / r.height
      if (!hx && !hy) return setBox({ ...b, x: clamp(b.x + dx, 0, 1 - b.w), y: clamp(b.y + dy, 0, 1 - b.h) })
      // 잡은 쪽의 반대편을 고정한다.
      const maxW = hx < 0 ? b.x + b.w : 1 - b.x, maxH = hy < 0 ? b.y + b.h : 1 - b.y
      let w = hx ? clamp(b.w + dx * hx, minW, maxW) : b.w
      let h = hy ? clamp(b.h + dy * hy, minH, maxH) : b.h
      if (unit) {
        w = Math.min(Math.max(w, h * unit), maxW, maxH * unit)
        h = w / unit
      }
      setBox({ w, h, x: hx < 0 ? b.x + b.w - w : b.x, y: hy < 0 ? b.y + b.h - h : b.y })
    }
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up) }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }
  const key = (ev: React.KeyboardEvent) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key]
    if (!d) return
    ev.preventDefault()
    setBox({ ...box, x: clamp(box.x + d[0] * 0.01, 0, 1 - box.w), y: clamp(box.y + d[1] * 0.01, 0, 1 - box.h) })
  }

  const apply = () => {
    const old = (e.cropH * H) / (e.cropW * W), now = (box.h * H) / (box.w * W)
    onApply({
      cropX: box.x, cropY: box.y, cropW: box.w, cropH: box.h, zoom: 1, panX: 0, panY: 0,
      // 찌그러뜨려 둔 정도는 유지한다.
      ...(e.fit === 'original' ? {} : { frameH: clamp(Math.round((e.frameH * now) / old), 20, 2400) }),
    })
    dlg.current!.close()
  }

  const pct = (v: number) => v * 100 + '%'
  return (
    <dialog ref={dlg} className="cropdlg" onClose={onClose} aria-label="사진 자르기">
      <header><h1>사진 자르기</h1><small>{Math.round(box.w * W)} × {Math.round(box.h * H)}px</small></header>
      <div className="croparea" style={{ aspectRatio: `${W} / ${H}`, width: `min(100%, calc(56dvh * ${W / H}))` }} ref={area}>
        <canvas ref={canvas} />
        <div className="cropbox" tabIndex={0} role="group" aria-label="자를 부분" style={{ left: pct(box.x), top: pct(box.y), width: pct(box.w), height: pct(box.h) }}
          onPointerDown={(ev) => drag(ev, 0, 0)} onKeyDown={key}>
          {HANDLES.filter(([x, y]) => !unit || (x && y)).map(([x, y]) => (
            <i key={`${x}${y}`} data-h={`${x},${y}`} style={{ left: pct((x + 1) / 2), top: pct((y + 1) / 2), cursor: !x ? 'ns-resize' : !y ? 'ew-resize' : x === y ? 'nwse-resize' : 'nesw-resize' }}
              onPointerDown={(ev) => drag(ev, x, y)} />
          ))}
        </div>
      </div>
      <Seg label="자르는 비율" value={ratio} onChange={pickRatio} options={RATIOS} />
      <footer>
        <button onClick={() => { setRatio('free'); setBox(FULL) }}>전체로</button>
        <span />
        <button onClick={() => dlg.current!.close()}>취소</button>
        <button className="main" onClick={apply}>자르기</button>
      </footer>
    </dialog>
  )
}
