import { redo, redoDepth, undo, undoDepth } from 'prosemirror-history'
import type { EditorView } from 'prosemirror-view'
import { useRef, useState } from 'react'
import { fontDef, fontList, fontStack, isInstalled } from '../fonts.ts'
import { PALETTE } from '../model.ts'
import type { Which } from '../Stage.tsx'
import { applyStyle, currentStyle, plainSlice, selectUnit, targetOf, type StylePatch } from '../text/schema.ts'
import type { Align, Project } from '../types.ts'
import { Check, HexInput, Section, Seg, Slider } from '../ui.tsx'

interface Props {
  project: Project
  which: Which
  editing: boolean
  view: EditorView | null
  onWhich: (w: Which) => void
  onProject: (p: Partial<Project>) => void
  onAddFont: (f: File[]) => void
  onRemoveFont: (id: string) => void
}

const FORMATS: { f: (w: string, p: string) => string; align: Align }[] = [
  { f: (w) => `-${w} 中`, align: 'right' },
  { f: (w, p) => `by.${w} ${p}`.trimEnd(), align: 'center' },
  { f: (w, p) => `by. ${w} 中 ${p}`.trimEnd(), align: 'center' },
  { f: (w, p) => `출처 : ${w} ${p}`.trimEnd(), align: 'right' },
]

/** 편집기에서 초점을 뺏지 않는 버튼용 */
const hold = (e: React.MouseEvent) => { if ((e.target as HTMLElement).closest('button')) e.preventDefault() }

export function TextPanel(p: Props) {
  const { view, project } = p
  const [open, setOpen] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  if (!view) return null
  const target = targetOf(view.state, p.editing)
  const st = currentStyle(view.state, target)
  const apply = (patch: StylePatch) => view.dispatch(applyStyle(view.state, patch, target))
  const unit = (u: 'word' | 'sentence' | 'line' | 'all') => { view.focus(); view.dispatch(selectUnit(view.state, u)) }
  const def = fontDef(st.font)

  const L = project.layout
  const writeSource = (text: string, align?: Align) => {
    const v = p.which === 'source' ? view : null
    const doc = plainSlice(text).content
    if (v) {
      const tr = v.state.tr.replaceWith(0, v.state.doc.content.size, doc)
      if (align) tr.setDocAttribute('align', align)
      v.dispatch(tr)
    }
  }
  const sourceText = view.state.doc.textContent
  const setMeta = (work: string, people: string) => {
    // 양식 버튼으로 넣은 출처는 작품명을 고치면 따라 바뀐다. 직접 고쳐 쓴 출처는 건드리지 않는다.
    const hit = FORMATS.find((x) => (project.work || project.people) && x.f(project.work, project.people) === sourceText)
    p.onProject({ work, people })
    if (hit) writeSource(hit.f(work, people))
  }

  return (
    <div data-keep-edit onMouseDown={hold}>
      <Section title="편집할 곳">
        <Seg label="편집할 곳" value={p.which} onChange={p.onWhich} options={[['body', '대사'], ['source', '출처']]} />
      </Section>

      {p.which === 'source' && (
        <Section title="출처">
          <Check label="출처 넣기" value={L.showSource} onChange={(showSource) => p.onProject({ layout: { ...L, showSource } })} />
          <label className="field"><span>작품명</span><input type="text" value={project.work} onChange={(e) => setMeta(e.target.value, project.people)} /></label>
          <label className="field"><span>인물</span><input type="text" value={project.people} placeholder="예: 민서&준호" onChange={(e) => setMeta(project.work, e.target.value)} /></label>
          <div className="btns formats">
            {FORMATS.map((x, i) => (
              <button key={i} onClick={() => writeSource(x.f(project.work || '작품명', project.people), x.align)}>{x.f(project.work || '작품명', project.people || '인물')}</button>
            ))}
          </div>
          <p className="note">버튼을 누르면 그 모양으로 들어갑니다. 결과물에서 직접 고쳐 써도 됩니다.</p>
        </Section>
      )}

      <Section title="적용 범위" side={
        <span className="side">
          <button aria-label="실행 취소" title="실행 취소 (Ctrl+Z)" disabled={!undoDepth(view.state)} onClick={() => undo(view.state, view.dispatch)}>↶</button>
          <button aria-label="다시 실행" title="다시 실행 (Ctrl+Y)" disabled={!redoDepth(view.state)} onClick={() => redo(view.state, view.dispatch)}>↷</button>
        </span>
      }>
        <p className="target" data-testid="target">
          {target === 'selection' ? '고른 글자에 적용' : target === 'line' ? '커서가 있는 줄에 적용' : '전체에 적용'}
        </p>
        <div className="btns">
          <button onClick={() => unit('word')}>단어</button>
          <button onClick={() => unit('sentence')}>문장</button>
          <button onClick={() => unit('line')}>줄</button>
          <button onClick={() => unit('all')}>전체</button>
        </div>
      </Section>

      <Section title="색">
        <div className="swatches">
          {PALETTE.map(([n, c]) => (
            <button key={c} title={`${n} ${c}`} aria-label={n} aria-pressed={st.color.toUpperCase() === c} style={{ background: c }} onClick={() => apply({ color: c })} />
          ))}
          <HexInput label="글자색" value={st.color} onChange={(color) => apply({ color })} />
        </div>
      </Section>

      <Section title="글꼴">
        <button className="fontnow" aria-expanded={open} onClick={() => setOpen(!open)} style={{ fontFamily: fontStack(st.font) }}>{def.label}<i>{open ? '▴' : '▾'}</i></button>
        {open && (
          <div className="fonts" role="listbox" aria-label="글꼴">
            {fontList().map((f) => (
              <div key={f.id} className="fontrow">
                <button role="option" aria-selected={f.id === st.font} style={{ fontFamily: fontStack(f.id) }} onClick={() => apply({ font: f.id })}>
                  <b>{f.label}</b><span>"가지마.... 나 너 사랑해"</span>
                </button>
                {f.local && !isInstalled(f.local) && <small>이 기기에 없어 비슷한 글꼴로 나옵니다</small>}
                {f.user && <button className="x" aria-label={`${f.label} 지우기`} onClick={() => p.onRemoveFont(f.id)}>×</button>}
              </div>
            ))}
          </div>
        )}
        <div className="btns"><button onClick={() => file.current?.click()}>글꼴 파일 추가</button></div>
        <input ref={file} type="file" hidden multiple accept=".ttf,.otf,.woff,.woff2" data-testid="font-file"
          onChange={(e) => { p.onAddFont([...(e.target.files ?? [])]); e.target.value = '' }} />
      </Section>

      <Section title="크기와 간격">
        <Slider label="글자 크기" value={st.size} min={8} max={60} reset={15} onChange={(size) => apply({ size })} />
        <Slider label="글자 간격" value={st.spacing} min={-5} max={20} step={0.5} reset={0} onChange={(spacing) => apply({ spacing })} />
        <Slider label="줄 간격" value={st.lineHeight} min={0.8} max={4} step={0.05} reset={1.6} onChange={(lineHeight) => apply({ lineHeight })} />
        <Seg label="정렬" value={st.align} onChange={(align) => apply({ align })} options={[['left', '왼쪽'], ['center', '가운데'], ['right', '오른쪽']]} />
        <Check label="글자 테두리를 계단지게" value={L.jagged} onChange={(jagged) => p.onProject({ layout: { ...L, jagged } })} />
      </Section>
    </div>
  )
}
