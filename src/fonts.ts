import type { UserFont } from './types.ts'

export interface FontDef {
  id: string
  label: string
  /** 기기에 설치된 글꼴 이름 */
  local?: string
  /** 앱이 불러오는 글꼴 이름 (local 이 있으면 대체용) */
  web?: string
  user?: boolean
}

export const BUILTIN: FontDef[] = [
  { id: 'gulim', label: '굴림', local: 'Gulim', web: 'Baekmuk Gulim' },
  { id: 'gulimche', label: '굴림체', local: 'GulimChe', web: 'Baekmuk Gulim' },
  { id: 'dotum', label: '돋움', local: 'Dotum', web: 'Baekmuk Dotum' },
  { id: 'dotumche', label: '돋움체', local: 'DotumChe', web: 'Baekmuk Dotum' },
  { id: 'nanumpen', label: '나눔손글씨 펜', web: 'Nanum Pen Script' },
  { id: 'rami', label: '어비 라미체', web: 'UhBee Rami' },
  { id: 'jaeyoun', label: '어비 재윤체', web: 'UhBee Jaeyoun' },
  { id: 'yeonie', label: '어비 여니체', web: 'UhBee Yeonie' },
  { id: 'soyun', label: '어비 소윤체', web: 'UhBee Soyun' },
  { id: 'galmuri11', label: 'Galmuri 11', web: 'Galmuri11' },
  { id: 'galmuri14', label: 'Galmuri 14', web: 'Galmuri14' },
  { id: 'neodgm', label: 'Neo둥근모', web: 'NeoDunggeunmo' },
]

const KOR: Record<string, string> = { Gulim: '굴림', GulimChe: '굴림체', Dotum: '돋움', DotumChe: '돋움체' }
const user = new Map<string, FontDef>()
export const fontList = () => [...BUILTIN, ...user.values()]
export const fontDef = (id: string) => BUILTIN.find((f) => f.id === id) ?? user.get(id) ?? BUILTIN[0]

export function fontStack(id: string) {
  const f = fontDef(id)
  const names = [f.local, f.local && KOR[f.local], f.web, 'Gulim', '굴림', 'Baekmuk Gulim'].filter(Boolean)
  return [...new Set(names)].map((n) => `'${n}'`).join(', ') + ', sans-serif'
}

const installed = new Map<string, boolean>()
export function isInstalled(name: string) {
  let v = installed.get(name)
  if (v === undefined) {
    const c = document.createElement('canvas').getContext('2d')!
    const w = (f: string) => ((c.font = `64px ${f}`), c.measureText('mmiW가나.,').width)
    v = ['monospace', 'serif'].some((g) => w(`'${name}', '${KOR[name] ?? name}', ${g}`) !== w(g))
    installed.set(name, v)
  }
  return v
}

/** 그리기 전에 필요한 웹 글꼴을 모두 받아 둔다. */
export async function ensureFonts(uses: Map<string, string>) {
  const jobs: Promise<unknown>[] = []
  for (const [id, text] of uses) {
    const f = fontDef(id)
    if (f.web && !(f.local && isInstalled(f.local))) jobs.push(document.fonts.load(`16px '${f.web}'`, text || '가'))
    if (!isInstalled('Gulim')) jobs.push(document.fonts.load(`16px 'Baekmuk Gulim'`, text || '가'))
  }
  await Promise.allSettled(jobs)
}

export async function registerFont(f: UserFont) {
  if (user.has(f.id)) return
  const face = new FontFace(f.id, await f.data.arrayBuffer())
  await face.load()
  document.fonts.add(face)
  user.set(f.id, { id: f.id, label: f.name, web: f.id, user: true })
}
export function unregisterFont(id: string) {
  user.delete(id)
  for (const face of document.fonts) if (face.family.replace(/['"]/g, '') === id) document.fonts.delete(face)
}

export async function fontFromFile(file: File): Promise<UserFont> {
  const buf = await file.arrayBuffer()
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', buf))
  const id = 'user-' + [...hash.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('')
  return { id, name: file.name.replace(/\.(ttf|otf|woff2?)$/i, ''), data: new Blob([buf]) }
}
