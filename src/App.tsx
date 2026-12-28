import type { EditorView } from 'prosemirror-view'
import { TextSelection } from 'prosemirror-state'
import { flushSync } from 'react-dom'
import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { exportBackup, importBackup } from './backup.ts'
import { deleteFont, lastProject, listFonts, saveFont, saveProject, setLast } from './db.ts'
import { fontFromFile, registerFont, unregisterFont } from './fonts.ts'
import { newProject, PHOTO_DEFAULT } from './model.ts'
import { Crop } from './panels/Crop.tsx'
import { LayoutPanel } from './panels/LayoutPanel.tsx'
import { PhotoPanel } from './panels/PhotoPanel.tsx'
import { TextPanel } from './panels/TextPanel.tsx'
import { WeatherPanel } from './panels/WeatherPanel.tsx'
import { Works } from './panels/Works.tsx'
import type { Geometry } from './render/layout.ts'
import { decodePhoto, encode, render, toCanvas } from './render/pipeline.ts'
import { Stage, type Which } from './Stage.tsx'
import { fetchImage, toImageUrl } from './remote.ts'
import type { Layout, PhotoEdit, Project } from './types.ts'

type Tab = 'photo' | 'text' | 'weather' | 'layout'
const TABS: [Tab, string][] = [['photo', '사진'], ['text', '글자'], ['weather', '사이버 풍화'], ['layout', '레이아웃']]
/** 폰에서는 공유 창을 거쳐야 사진첩에 바로 넣을 수 있다. */
const CAN_SHARE = matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [new File([''], 'a.jpg', { type: 'image/jpeg' })] })
const FONT_RE = /\.(ttf|otf|woff2?)$/i

function saveAs(b: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(b)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}

function thumbOf(img: ImageData) {
  const c = document.createElement('canvas')
  const k = Math.min(96 / img.width, 96 / img.height)
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k))
  const x = c.getContext('2d')!
  x.imageSmoothingQuality = 'high'
  x.drawImage(toCanvas(img), 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.8)
}

export function App() {
  const [project, setProject] = useState<Project | null>(null)
  const [fatal, setFatal] = useState('')
  useEffect(() => {
    void (async () => {
      try {
        for (const f of await listFonts()) await registerFont(f).catch(() => {})
        setProject((await lastProject()) ?? newProject(true))
      } catch {
        setFatal('이 브라우저에서는 저장 공간을 쓸 수 없습니다. 시크릿 창이라면 일반 창에서 열어 주세요.')
      }
    })()
  }, [])
  if (fatal) return <p className="fatal">{fatal}</p>
  return project && <Editor initial={project} />
}

function Editor({ initial }: { initial: Project }) {
  const [project, setProject] = useState(initial)
  const [tab, setTab] = useState<Tab>('text')
  const [which, setWhich] = useState<Which>('body')
  const [editing, setEditing] = useState<Which | null>(null)
  const [img, setImg] = useState<ImageData | null>(null)
  const [geom, setGeom] = useState<Geometry | null>(null)
  const [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState<'save' | 'down' | null>(null)
  const [cropping, setCropping] = useState(false)
  const [works, setWorks] = useState(false)
  const [msg, setMsg] = useState('')
  const [saved, setSaved] = useState(true)
  const [fontVer, bumpFont] = useReducer((n: number) => n + 1, 0)
  const [, tick] = useReducer((n: number) => n + 1, 0)
  const views = useRef<Record<Which, EditorView | null>>({ body: null, source: null })
  const photoInput = useRef<HTMLInputElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const latest = useRef(project)
  const imgRef = useRef<{ id: string; img: ImageData } | null>(null)
  const dirty = useRef(false)

  const say = useCallback((t: string) => setMsg(t), [])
  useEffect(() => {
    if (!msg) return
    const t = setTimeout(() => setMsg(''), 3500)
    return () => clearTimeout(t)
  }, [msg])

  // ── 상태 변경과 자동 저장 ──
  const change = useCallback((f: (p: Project) => Partial<Project>) => {
    const next = { ...latest.current, ...f(latest.current), updatedAt: Date.now() }
    latest.current = next
    dirty.current = true
    setSaved(false)
    setProject(next)
  }, [])
  const flush = useCallback(async () => {
    if (!dirty.current) return true
    dirty.current = false
    const p = latest.current
    const shot = imgRef.current
    try {
      await saveProject(shot?.id === p.id ? { ...p, thumb: thumbOf(shot.img) } : p)
      if (!dirty.current) setSaved(true)
      return true
    } catch {
      dirty.current = true
      say('저장 공간이 부족해 자동 저장하지 못했습니다. 백업 파일을 받아 두세요.')
      return false
    }
  }, [say])
  useEffect(() => {
    const t = setTimeout(() => void flush(), 500)
    return () => clearTimeout(t)
  }, [project, flush])
  useEffect(() => {
    const now = () => void flush()
    document.addEventListener('visibilitychange', now)
    window.addEventListener('pagehide', now)
    return () => { document.removeEventListener('visibilitychange', now); window.removeEventListener('pagehide', now) }
  }, [flush])

  const open = useCallback(async (p: Project, isNew = false) => {
    if (!(await flush())) return
    latest.current = p
    setEditing(null); setWhich('body'); setImg(null); setGeom(null)
    imgRef.current = null
    setProject(p)
    if (isNew) { dirty.current = true; await flush() } else setLast(p.id)
  }, [flush])

  // ── 미리보기: 멈추면 굽고, 굽는 동안 또 바뀌면 마지막 상태만 다시 굽는다 ──
  const running = useRef(false)
  const again = useRef(false)
  const { photo, edit, body, source, layout, weather, id } = project
  const bake = useCallback(async () => {
    if (running.current) { again.current = true; return }
    running.current = true
    setBusy(true)
    do {
      again.current = false
      const p = latest.current
      try {
        const out = await render(p, (g) => latest.current.id === p.id && setGeom(g))
        if (latest.current.id === p.id) { imgRef.current = { id: p.id, img: out }; setImg(out) }
      } catch (e) {
        console.error(e)
        say('이미지를 만들지 못했습니다. 크기를 줄여 보세요.')
      }
    } while (again.current)
    running.current = false
    setBusy(false)
  }, [say])
  useEffect(() => {
    const t = setTimeout(() => void bake(), 60)
    return () => clearTimeout(t)
  }, [photo, edit, body, source, layout, weather, id, fontVer, bake])

  // ── 편집 상태 ──
  const exit = useCallback(() => {
    for (const v of Object.values(views.current)) {
      if (!v) continue
      if (!v.state.selection.empty) v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, v.state.selection.to)))
      v.dom.blur()
    }
    setEditing(null)
  }, [])
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as HTMLElement
      if (!t.closest('.menu')) setMenu(null)
      if (t.closest('[data-keep-edit]')) return
      // 입력 중이던 값은 선택이 풀리기 전에 확정한다. 순서가 바뀌면 전체 글자에 적용돼 버린다.
      const a = document.activeElement
      if (a instanceof HTMLInputElement) flushSync(() => a.blur())
      exit()
    }
    document.addEventListener('pointerdown', down)
    return () => document.removeEventListener('pointerdown', down)
  }, [exit])

  // ── 파일 받기 ──
  const setPhoto = useCallback(async (f: Blob) => {
    try {
      const c = await decodePhoto(f)
      change((p) => ({ photo: f, photoW: c.width, photoH: c.height, edit: { ...p.edit, cropX: 0, cropY: 0, cropW: 1, cropH: 1, fit: 'original', zoom: 1, panX: 0, panY: 0, scaleX: 100, scaleY: 100 } }))
      return true
    } catch {
      say('이 사진은 열 수 없습니다. JPG, PNG, GIF, WEBP로 바꿔서 넣어 주세요.')
      return false
    }
  }, [change, say])
  const setPhotoUrl = useCallback(async (text: string) => {
    const u = toImageUrl(text)
    if (!u) { say('이미지 주소가 아니에요.'); return false }
    const id = latest.current.id
    let b: Blob
    try { b = await fetchImage(u) } catch {
      say('이 주소에서 사진을 받지 못했습니다. 이미지를 복사해서 붙여넣어 보세요.')
      return false
    }
    // 받는 사이 다른 작업을 열었으면 넣지 않는다.
    return latest.current.id === id && setPhoto(b)
  }, [say, setPhoto])
  const addFonts = useCallback(async (files: File[]) => {
    for (const f of files) {
      try {
        const u = await fontFromFile(f)
        await registerFont(u)
        await saveFont(u)
        say(`${u.name} 글꼴을 추가했습니다.`)
      } catch { say(`${f.name}은(는) 글꼴로 쓸 수 없습니다.`) }
    }
    bumpFont()
  }, [say])
  const takeFiles = useCallback(async (files: File[]) => {
    const fonts = files.filter((f) => FONT_RE.test(f.name))
    if (fonts.length) return addFonts(fonts)
    const f = files[0]
    if (!f) return
    if (/\.(inso|json)$/i.test(f.name)) {
      try { await open(await importBackup(f), true); bumpFont(); say('작업을 가져왔습니다.') } catch (e) { say((e as Error).message) }
    } else await setPhoto(f)
  }, [addFonts, open, say, setPhoto])
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/'))
      const typing = (e.target as HTMLElement).closest?.('input, .ProseMirror')
      const text = e.clipboardData?.getData('text/plain') ?? ''
      if (!f && !typing && toImageUrl(text) && /^https?:/i.test(text.trim())) { e.preventDefault(); void setPhotoUrl(text); return }
      if (!f || (typing && text)) return
      e.preventDefault(); e.stopPropagation()
      void setPhoto(f)
    }
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault() }
    const drop = (e: DragEvent) => {
      if (!e.dataTransfer?.files.length) return
      e.preventDefault(); e.stopPropagation()
      void takeFiles([...e.dataTransfer.files])
    }
    document.addEventListener('paste', paste, true)
    document.addEventListener('dragover', over, true)
    document.addEventListener('drop', drop, true)
    return () => {
      document.removeEventListener('paste', paste, true)
      document.removeEventListener('dragover', over, true)
      document.removeEventListener('drop', drop, true)
    }
  }, [setPhoto, setPhotoUrl, takeFiles])

  // ── 내보내기 ──
  const fileName = (project.name.replace(/[\\/:*?"<>|]/g, '').trim() || 'inso').slice(0, 60)
  const download = async (type: 'image/png' | 'image/jpeg') => {
    setMenu(null)
    try { saveAs(await encode(await render(latest.current), type), fileName + (type === 'image/png' ? '.png' : '.jpg')) }
    catch { say('이미지를 만들지 못했습니다.') }
  }
  const copy = async () => {
    setMenu(null)
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': render(latest.current).then((i) => encode(i, 'image/png')) })])
      say('이미지를 복사했습니다.')
    } catch { say('이 브라우저에서는 이미지 복사가 막혀 있습니다. PNG로 내려받아 주세요.') }
  }
  const share = async () => {
    setMenu(null)
    try {
      const b = await encode(await render(latest.current), 'image/jpeg')
      await navigator.share({ files: [new File([b], fileName + '.jpg', { type: 'image/jpeg' })] })
    } catch (e) { if ((e as Error).name !== 'AbortError') say('공유하지 못했습니다. JPG로 저장해 주세요.') }
  }
  const saveNow = async () => { setMenu(null); dirty.current = true; if (await flush()) say('이 브라우저에 저장했습니다.') }
  const backup = async () => { setMenu(null); saveAs(await exportBackup(latest.current), fileName + '.inso') }

  const setEdit = (e: Partial<PhotoEdit>) => change((p) => ({ edit: { ...p.edit, ...e } }))
  const setLayout = (l: Partial<Layout>) => change((p) => ({ layout: { ...p.layout, ...l } }))
  const setView = useCallback((w: Which, v: EditorView | null) => { views.current[w] = v; tick() }, [])
  const pick = () => photoInput.current!.click()

  return (
    <div className="app">
      <header className="top">
        <input type="text" className="name" aria-label="작업 이름" value={project.name} onChange={(e) => change(() => ({ name: e.target.value }))} />
        <span className="state">{saved ? '저장됨' : '저장 중'}</span>
        <button onClick={() => void open(newProject(), true)}>새 작업</button>
        <button onClick={async () => { await flush(); setWorks(true) }}>불러오기</button>
        <div className="menu">
          <button aria-expanded={menu === 'save'} onClick={() => setMenu(menu === 'save' ? null : 'save')}>저장</button>
          {menu === 'save' && <div className="pop"><button onClick={saveNow}>지금 저장</button><button onClick={backup}>작업 파일로 백업</button></div>}
        </div>
        <div className="menu">
          <button className="main" aria-expanded={menu === 'down'} onClick={() => setMenu(menu === 'down' ? null : 'down')}>다운로드</button>
          {menu === 'down' && (
            <div className="pop">
              <button onClick={() => download('image/jpeg')}>JPG 저장</button>
              <button onClick={() => download('image/png')}>PNG 저장</button>
              <button onClick={copy}>이미지 복사</button>
              {CAN_SHARE && <button onClick={share}>공유 · 사진첩에 저장</button>}
            </div>
          )}
        </div>
      </header>

      <div className="book">
      <Stage
        key={project.id} project={project} img={img} geom={geom} busy={busy} editing={editing}
        onEditing={(w) => { setEditing(w); setWhich(w); setTab('text') }} onExit={exit} onView={setView} onSelect={tick}
        onDoc={(w, d) => change(() => ({ [w]: d }))} onEdit={setEdit} onPick={pick}
      />

      <aside>
        <nav role="tablist">
          {TABS.map(([t, l]) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => { setTab(t); window.scrollTo(0, 0) }}>{l}</button>)}
        </nav>
        <div className="panel" role="tabpanel">
          {tab === 'photo' && <PhotoPanel project={project} onEdit={setEdit} onPick={pick} onUrl={setPhotoUrl} onCrop={() => setCropping(true)} onRemove={() => change(() => ({ photo: null, photoW: 0, photoH: 0, edit: PHOTO_DEFAULT }))} />}
          {tab === 'text' && (
            <TextPanel
              project={project} which={which} editing={editing === which} view={views.current[which]}
              onWhich={(w) => { exit(); setWhich(w) }} onProject={(x) => change(() => x)} onAddFont={addFonts}
              onRemoveFont={async (f) => {
                if (!confirm('이 글꼴을 지울까요? 이 글꼴을 쓴 작업은 굴림으로 보입니다.')) return
                await deleteFont(f); unregisterFont(f); bumpFont()
              }}
            />
          )}
          {tab === 'weather' && <WeatherPanel weather={weather} onChange={(w) => change(() => ({ weather: w }))} />}
          {tab === 'layout' && <LayoutPanel project={project} textH={geom ? geom.totalH - geom.bodyY + layout.padT : 200} onLayout={setLayout} onEdit={setEdit} />}
        </div>
      </aside>
      </div>

      {cropping && project.photo && <Crop project={project} onApply={setEdit} onClose={() => setCropping(false)} />}
      {works && (
        <Works
          currentId={project.id} onClose={() => setWorks(false)} onOpen={(p) => void open(p)} onFile={() => fileInput.current!.click()}
          onDeleted={(x) => { if (x === latest.current.id) { dirty.current = false; void open(newProject(), true) } }}
        />
      )}
      <input ref={photoInput} type="file" hidden accept="image/*" data-testid="photo-file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void setPhoto(f); e.target.value = '' }} />
      <input ref={fileInput} type="file" hidden accept=".inso,.json" data-testid="backup-file" onChange={(e) => { const f = e.target.files?.[0]; if (f) { setWorks(false); void takeFiles([f]) } e.target.value = '' }} />
      <div className="toast" role="status">{msg}</div>
    </div>
  )
}
