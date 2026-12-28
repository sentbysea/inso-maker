import { useState } from 'react'
import { PHOTO_DEFAULT } from '../model.ts'
import { originalHeight, photoHeight } from '../render/layout.ts'
import type { PhotoEdit, Project } from '../types.ts'
import { Check, Section, Seg, Slider } from '../ui.tsx'

interface Props { project: Project; onEdit: (e: Partial<PhotoEdit>) => void }

export function PhotoFrame({ project, onEdit }: Props) {
  const e = project.edit
  const natural = originalHeight(project)
  const setFit = (fit: PhotoEdit['fit']) => onEdit(fit === 'original' ? { fit } : { fit, frameH: photoHeight(project) })
  const squash = (k: number) => onEdit({ fit: 'stretch', frameH: Math.round(natural * k) })
  return (
    <>
      <Seg label="사진 맞춤" value={e.fit} onChange={setFit} options={[['original', '원본 비율'], ['crop', '칸 채우기'], ['stretch', '찌그러뜨리기']]} />
      {e.fit !== 'original' && <Slider label="사진 높이" value={e.frameH} min={20} max={Math.max(1200, e.frameH)} reset={natural} onChange={(frameH) => onEdit({ frameH })} />}
      {e.fit === 'crop' && (
        <>
          <p className="note">결과물의 사진을 끌면 위치가 바뀝니다.</p>
          <Slider label="확대" value={e.zoom} min={1} max={5} step={0.01} reset={1} onChange={(zoom) => onEdit({ zoom })} />
          <Slider label="좌우 위치" value={Math.round(e.panX * 100)} min={-100} max={100} reset={0} onChange={(v) => onEdit({ panX: v / 100 })} />
          <Slider label="상하 위치" value={Math.round(e.panY * 100)} min={-100} max={100} reset={0} onChange={(v) => onEdit({ panY: v / 100 })} />
          <Slider label="가로 비율" value={e.scaleX} min={30} max={300} reset={100} onChange={(v) => onEdit(e.lock ? { scaleX: v, scaleY: v } : { scaleX: v })} />
          <Slider label="세로 비율" value={e.scaleY} min={30} max={300} reset={100} onChange={(v) => onEdit(e.lock ? { scaleX: v, scaleY: v } : { scaleY: v })} />
          <Check label="가로세로 비율 고정" value={e.lock} onChange={(lock) => onEdit(lock ? { lock, scaleY: e.scaleX } : { lock })} />
        </>
      )}
      <div className="btns">
        <button onClick={() => squash(0.72)}>납작하게</button>
        <button onClick={() => squash(1.3)}>길쭉하게</button>
      </div>
    </>
  )
}

function UrlInput({ onUrl }: { onUrl: (s: string) => Promise<boolean> }) {
  const [t, setT] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <>
      <form className="url" onSubmit={async (e) => {
        e.preventDefault()
        if (!t.trim() || busy) return
        setBusy(true)
        if (await onUrl(t)) setT('')
        setBusy(false)
      }}>
        <input type="text" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} aria-label="이미지 주소" placeholder="이미지 주소" value={t} onChange={(e) => setT(e.target.value)} />
        <button disabled={busy}>{busy ? '받는 중' : '넣기'}</button>
      </form>
      <p className="note">그 사이트가 직접 받기를 막아 두었으면 이미지 주소만 중계 서비스(wsrv.nl)로 보내 받아옵니다.</p>
    </>
  )
}

export function PhotoPanel(p: Props & { onPick: () => void; onRemove: () => void; onUrl: (s: string) => Promise<boolean>; onCrop: () => void }) {
  const e = p.project.edit
  const S = (k: keyof PhotoEdit, label: string, min: number, max: number) => (
    <Slider label={label} value={e[k] as number} min={min} max={max} reset={PHOTO_DEFAULT[k] as number} onChange={(v) => p.onEdit({ [k]: v })} />
  )
  if (!p.project.photo)
    return (
      <Section title="사진">
        <div className="btns"><button className="main" onClick={p.onPick}>사진 고르기</button></div>
        <UrlInput onUrl={p.onUrl} />
        <p className="note">창 아무 곳에나 끌어다 놓거나 Ctrl+V로 붙여넣어도 됩니다. 내 사진은 이 브라우저 밖으로 나가지 않습니다.</p>
      </Section>
    )
  return (
    <>
      <Section title="사진">
        <div className="btns">
          <button className="main" onClick={p.onCrop}>자르기</button>
          <button onClick={p.onPick}>사진 바꾸기</button>
          <button onClick={p.onRemove}>사진 빼기</button>
          <button onClick={() => p.onEdit(PHOTO_DEFAULT)}>원본 상태로</button>
        </div>
        <UrlInput onUrl={p.onUrl} />
      </Section>
      <Section title="크기와 비율"><PhotoFrame project={p.project} onEdit={p.onEdit} /></Section>
      <Section title="색">
        {S('brightness', '밝기', -100, 100)}
        {S('contrast', '대비', -100, 100)}
        {S('saturation', '채도', -100, 100)}
        {S('temperature', '색온도', -100, 100)}
      </Section>
      <Section title="화질">
        {S('blur', '흐림', 0, 100)}
        {S('sharpen', '선명도', 0, 100)}
        {S('lowres', '해상도', 5, 100)}
        {S('jpeg', 'JPEG 품질', 1, 100)}
      </Section>
    </>
  )
}
