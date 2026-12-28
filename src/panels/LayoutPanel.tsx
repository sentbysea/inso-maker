import { LAYOUT_DEFAULT } from '../model.ts'
import type { Layout, PhotoEdit, Project } from '../types.ts'
import { Check, HexInput, NumberInput, Section, Seg, Slider } from '../ui.tsx'
import { PhotoFrame } from './PhotoPanel.tsx'

const WIDTHS = [240, 320, 380, 400, 480, 600]

export function LayoutPanel(p: { project: Project; textH: number; onLayout: (l: Partial<Layout>) => void; onEdit: (e: Partial<PhotoEdit>) => void }) {
  const L = p.project.layout
  const S = (k: keyof Layout, label: string, max: number, min = 0) => (
    <Slider label={label} value={L[k] as number} min={min} max={max} reset={LAYOUT_DEFAULT[k] as number} onChange={(v) => p.onLayout({ [k]: v })} />
  )
  return (
    <>
      <Section title="이미지 크기">
        <div className="btns widths">
          {WIDTHS.map((w) => <button key={w} aria-pressed={L.width === w} onClick={() => p.onLayout({ width: w })}>{w}</button>)}
        </div>
        <label className="field"><span>가로 폭</span><NumberInput label="가로 폭" value={L.width} min={80} max={1600} onChange={(width) => p.onLayout({ width: Math.round(width) })} /></label>
        <Check label="출력 크기를 따로 정하기" value={L.outWidth > 0} onChange={(on) => p.onLayout({ outWidth: on ? L.width : 0 })} />
        {L.outWidth > 0 && (
          <>
            <label className="field"><span>출력 폭</span><NumberInput label="출력 폭" value={L.outWidth} min={40} max={2400} onChange={(v) => p.onLayout({ outWidth: Math.max(40, Math.round(v)) })} /></label>
            <p className="note">가로 폭 크기로 다 만들고 풍화한 뒤, 마지막에 이 폭으로 늘리거나 줄입니다.</p>
          </>
        )}
      </Section>
      {p.project.photo && <Section title="사진 비율"><PhotoFrame project={p.project} onEdit={p.onEdit} /></Section>}
      <Section title="대사 영역">
        <Seg label="대사 영역 높이" value={L.textAuto ? 'auto' : 'manual'} options={[['auto', '높이 자동'], ['manual', '높이 직접']]}
          onChange={(v) => p.onLayout(v === 'auto' ? { textAuto: true } : { textAuto: false, textH: Math.round(p.textH) })} />
        {!L.textAuto && <Slider label="높이" value={L.textH} min={10} max={1200} onChange={(textH) => p.onLayout({ textH })} />}
        {S('gap', '사진과 간격', 100)}
        {S('padT', '위 여백', 150)}
        {S('padB', '아래 여백', 150)}
        {S('padL', '왼쪽 여백', 150)}
        {S('padR', '오른쪽 여백', 150)}
        <div className="field"><span>배경색</span><HexInput label="배경색" value={L.bg} onChange={(bg) => p.onLayout({ bg })} /></div>
        <div className="btns">
          {[['흰색', '#ffffff'], ['기본', '#fdfefb'], ['연두빛', '#f3fdf3'], ['미색', '#fbf9ee']].map(([n, c]) => (
            <button key={c} aria-pressed={L.bg.toLowerCase() === c} onClick={() => p.onLayout({ bg: c })}>{n}</button>
          ))}
        </div>
      </Section>
      <Section title="출처 영역">
        <Check label="출처 넣기" value={L.showSource} onChange={(showSource) => p.onLayout({ showSource })} />
        {L.showSource && L.textAuto && S('sourceGap', '대사와 간격', 150)}
      </Section>
      <div className="btns"><button onClick={() => p.onLayout(LAYOUT_DEFAULT)}>레이아웃 기본값으로</button></div>
    </>
  )
}
