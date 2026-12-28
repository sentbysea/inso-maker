import { listFonts, saveFont } from './db.ts'
import { registerFont } from './fonts.ts'
import { normalize } from './model.ts'
import { usedFonts } from './render/layout.ts'
import { decodePhoto } from './render/pipeline.ts'
import { parseDoc } from './text/schema.ts'
import type { Project, UserFont } from './types.ts'

const toDataUrl = (b: Blob) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader()
    r.onload = () => ok(r.result as string)
    r.onerror = () => no(r.error)
    r.readAsDataURL(b)
  })

function fromDataUrl(s: unknown): Blob {
  const m = typeof s === 'string' && /^data:([\w./+-]*)[^,]*;base64,/.exec(s)
  if (!m) throw new Error('파일 안의 자료가 깨져 있어요.')
  const bin = atob((s as string).slice(m[0].length))
  const u = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i)
  return new Blob([u], { type: m[1] })
}

/** 작업 하나를 사진·서식·풍화 설정·사용한 추가 글꼴까지 한 파일로 묶는다. */
export async function exportBackup(p: Project): Promise<Blob> {
  const used = new Set(usedFonts(p))
  const fonts = (await listFonts()).filter((f) => used.has(f.id))
  const data = {
    app: 'inso-maker', version: 1,
    project: { ...p, photo: p.photo ? await toDataUrl(p.photo) : null },
    fonts: await Promise.all(fonts.map(async (f) => ({ id: f.id, name: f.name, data: await toDataUrl(f.data) }))),
  }
  return new Blob([JSON.stringify(data)], { type: 'application/json' })
}

export async function importBackup(file: Blob): Promise<Project> {
  let d
  try { d = JSON.parse(await file.text()) } catch { throw new Error('inso-maker 작업 파일이 아니에요.') }
  if (d?.app !== 'inso-maker' || !d.project) throw new Error('inso-maker 작업 파일이 아니에요.')
  try { parseDoc(d.project.body); parseDoc(d.project.source) } catch { throw new Error('대사 자료가 깨져 있어요.') }
  const photo = d.project.photo ? fromDataUrl(d.project.photo) : null
  const fonts: UserFont[] = []
  for (const f of Array.isArray(d.fonts) ? d.fonts : []) {
    if (typeof f?.id !== 'string' || !/^user-[0-9a-f]{16}$/.test(f.id)) continue
    fonts.push({ id: f.id, name: String(f.name), data: fromDataUrl(f.data) })
  }
  const p = normalize({ ...d.project, photo })
  if (photo) {
    const c = await decodePhoto(photo).catch(() => { throw new Error('백업 안의 사진을 열 수 없어요.') })
    p.photoW = c.width; p.photoH = c.height
  }
  for (const f of fonts) { await registerFont(f); await saveFont(f) }
  // 기존 작업을 덮어쓰지 않도록 새 번호를 준다.
  return { ...p, id: crypto.randomUUID(), updatedAt: Date.now() }
}
