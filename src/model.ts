import type { DocJSON, Layout, PhotoEdit, Project, TextAttrs } from './types.ts'
import { presetWeather, NEUTRAL, META } from './weather.ts'

export const PALETTE = [
  ['검정', '#191919'], ['회색', '#666666'], ['탁한 분홍', '#B15E80'],
  ['자주색', '#923C70'], ['적갈색', '#884747'], ['탁한 파랑', '#516580'],
] as const

export const TEXT_DEFAULT: TextAttrs = { font: 'gulim', size: 15, color: '#191919', spacing: 0, lineHeight: 1.6, align: 'left' }

export const PHOTO_DEFAULT: PhotoEdit = {
  cropX: 0, cropY: 0, cropW: 1, cropH: 1,
  fit: 'original', frameH: 240, zoom: 1, panX: 0, panY: 0, scaleX: 100, scaleY: 100, lock: true,
  brightness: 0, contrast: 0, saturation: 0, temperature: 0, blur: 0, sharpen: 0, lowres: 100, jpeg: 100,
}

export const LAYOUT_DEFAULT: Layout = {
  width: 380, outWidth: 0, textAuto: true, textH: 200, gap: 0, padT: 3, padR: 5, padB: 10, padL: 5,
  bg: '#fdfefb', showSource: true, sourceGap: 14, jagged: false,
}

type Line = string | [string, string]
export const makeDoc = (lines: Line[], attrs: Partial<TextAttrs> = {}): DocJSON => ({
  type: 'doc',
  attrs: { ...TEXT_DEFAULT, ...attrs },
  content: lines.map((l) => {
    const [text, color] = typeof l === 'string' ? [l, null] : l
    if (!text) return { type: 'paragraph' }
    return { type: 'paragraph', content: [{ type: 'text', text, ...(color ? { marks: [{ type: 'ink', attrs: { color } }] } : {}) }] }
  }),
})

export function newProject(sample = false): Project {
  const now = Date.now()
  return {
    id: crypto.randomUUID(), name: '새 작업', createdAt: now, updatedAt: now,
    photo: null, photoW: 0, photoH: 0, edit: { ...PHOTO_DEFAULT },
    body: sample
      ? makeDoc(['"너 지금 어디야"', '"....그냥 밖"', '"비 오잖아. 우산은?"', '', '"있어...신경 꺼"', ['"거짓말 하지마.. 니 뒤에서 다 보고있어"', '#923C70'], ''])
      : makeDoc(['']),
    source: makeDoc([sample ? '-비오는날그자식이나타났다 中' : ''], { align: 'right' }),
    work: '', people: '', layout: { ...LAYOUT_DEFAULT },
    weather: presetWeather('싸이월드 저장본', { scope: 'all', seed: Math.floor(Math.random() * 1e9) }),
    thumb: '',
  }
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** 기본값 위에 같은 자료형의 값만 덮어쓴다. (백업 파일·예전 저장본 대비) */
function merge<T extends object>(def: T, raw: unknown): T {
  const out = { ...def } as Record<string, unknown>
  if (raw && typeof raw === 'object')
    for (const k of Object.keys(def)) {
      const v = (raw as Record<string, unknown>)[k]
      if (typeof v === typeof out[k] && (typeof v !== 'number' || isNum(v))) out[k] = v
    }
  return out as T
}

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

export function normalize(raw: Partial<Project>): Project {
  const d = newProject()
  const w = merge(d.weather, raw.weather)
  w.base = merge(NEUTRAL, raw.weather?.base)
  for (const m of META) w.base[m.k] = clamp(w.base[m.k], m.min, m.max)
  w.amount = clamp(w.amount, 0, 100)
  w.anchor = clamp(w.anchor, 0, 100)
  const layout = merge(d.layout, raw.layout)
  layout.width = clamp(Math.round(layout.width), 80, 1600)
  layout.outWidth = layout.outWidth ? clamp(Math.round(layout.outWidth), 40, 2400) : 0
  const edit = merge(d.edit, raw.edit)
  edit.frameH = clamp(Math.round(edit.frameH), 20, 2400)
  edit.cropW = clamp(edit.cropW, 0.005, 1); edit.cropH = clamp(edit.cropH, 0.005, 1)
  edit.cropX = clamp(edit.cropX, 0, 1 - edit.cropW); edit.cropY = clamp(edit.cropY, 0, 1 - edit.cropH)
  const m = merge(d, raw)
  return { ...m, photo: raw.photo instanceof Blob ? raw.photo : null, weather: w, layout, edit }
}
