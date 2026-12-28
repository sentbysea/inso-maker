import { useEffect, useRef, useState } from 'react'
import { deleteProject, listProjects, saveProject } from '../db.ts'
import { normalize } from '../model.ts'
import type { Project } from '../types.ts'

export function Works(p: { currentId: string; onOpen: (x: Project) => void; onDeleted: (id: string) => void; onFile: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [list, setList] = useState<Project[] | null>(null)
  const load = () => listProjects().then(setList)
  useEffect(() => { ref.current!.showModal(); void load() }, [])
  const copy = async (x: Project) => {
    const now = Date.now()
    await saveProject({ ...x, id: crypto.randomUUID(), name: x.name + ' 복사본', createdAt: now, updatedAt: now })
    localStorage.setItem('inso-maker:last', p.currentId)
    await load()
  }
  const del = async (x: Project) => {
    if (!confirm(`"${x.name}" 작업을 지울까요? 되돌릴 수 없습니다.`)) return
    await deleteProject(x.id)
    p.onDeleted(x.id)
    await load()
  }
  return (
    <dialog ref={ref} onClose={p.onClose} onClick={(e) => e.target === ref.current && ref.current.close()} aria-label="불러오기">
      <header><h1>불러오기</h1><button onClick={p.onFile}>작업 파일 가져오기</button><button aria-label="닫기" onClick={() => ref.current!.close()}>×</button></header>
      <ul className="works">
        {list?.map((x) => (
          <li key={x.id} className={x.id === p.currentId ? 'now' : ''}>
            <button className="open" onClick={() => { p.onOpen(normalize(x)); ref.current?.close() }}>
              {x.thumb ? <img src={x.thumb} alt="" /> : <i />}
              <span><b>{x.name}</b><small>{new Date(x.updatedAt).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })}</small></span>
            </button>
            <button onClick={() => copy(x)}>복제</button>
            <button onClick={() => del(x)}>삭제</button>
          </li>
        ))}
        {list?.length === 0 && <li>저장된 작업이 없습니다.</li>}
      </ul>
    </dialog>
  )
}
