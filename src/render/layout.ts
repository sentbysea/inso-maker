import { DOMSerializer, type Node } from 'prosemirror-model'
import { ensureFonts } from '../fonts.ts'
import { baseCss, parseDoc, schema } from '../text/schema.ts'
import { clamp } from '../model.ts'
import type { DocJSON, Layout, PhotoEdit, Project, TextAttrs } from '../types.ts'

interface Glyph { ch: string; x: number; y: number; font: string; color: string }
interface Block { height: number; glyphs: Glyph[] }

export interface Geometry {
  width: number
  photoH: number
  bodyY: number
  sourceY: number
  totalH: number
}
export interface TextLayout extends Geometry { body: Block; source: Block | null }

export function photoHeight(p: Pick<Project, 'photo' | 'photoW' | 'photoH' | 'edit' | 'layout'>): number {
  if (!p.photo || !p.photoW) return 0
  return p.edit.fit === 'original' ? originalHeight(p) : p.edit.frameH
}
/** 잘라 낸 뒤의 사진 크기 */
export const cropSize = (p: Pick<Project, 'photoW' | 'photoH' | 'edit'>) => ({
  w: Math.max(1, p.photoW * p.edit.cropW), h: Math.max(1, p.photoH * p.edit.cropH),
})
export function originalHeight(p: { photoW: number; photoH: number; edit: PhotoEdit; layout: Layout }) {
  const c = cropSize(p)
  return clamp(Math.round((p.layout.width * c.h) / c.w), 1, 4000)
}

/** 사진을 칸 안에 놓을 위치. 어떤 값이어도 빈틈이 생기지 않는다. */
export function photoRect(iw: number, ih: number, W: number, H: number, e: PhotoEdit) {
  if (e.fit !== 'crop') return { x: 0, y: 0, w: W, h: H }
  const cover = Math.max(W / iw, H / ih)
  let w = iw * cover * e.zoom * (e.scaleX / 100)
  let h = ih * cover * e.zoom * (e.scaleY / 100)
  const k = Math.max(1, W / w, H / h)
  w *= k; h *= k
  return { x: ((W - w) / 2) * (1 - e.panX), y: ((H - h) / 2) * (1 - e.panY), w, h }
}

let probe: HTMLDivElement | null = null
const seg = new Intl.Segmenter('ko', { granularity: 'grapheme' })
const mctx = document.createElement('canvas').getContext('2d')!

/** 편집기와 같은 CSS 로 배치한 뒤 글자마다 자리를 읽는다. 줄바꿈·공백·행간이 편집 화면과 일치한다. */
function measure(doc: Node, width: number): Block {
  if (!probe) {
    probe = document.createElement('div')
    probe.className = 'ink-probe'
    probe.setAttribute('aria-hidden', 'true')
    document.body.append(probe)
  }
  const el = document.createElement('div')
  el.className = 'ink'
  el.style.cssText = baseCss(doc.attrs as TextAttrs)
  el.style.width = width + 'px'
  el.append(DOMSerializer.fromSchema(schema).serializeFragment(doc.content))
  for (const p of el.children) if (!p.firstChild) p.append(document.createElement('br'))
  probe.replaceChildren(el)

  const o = el.getBoundingClientRect()
  const glyphs: Glyph[] = []
  const range = document.createRange()
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) {
    const t = walk.currentNode as Text
    const cs = getComputedStyle(t.parentElement!)
    const font = `${cs.fontSize} ${cs.fontFamily}`
    mctx.font = font
    const m = mctx.measureText('가')
    for (const { segment, index } of seg.segment(t.data)) {
      if (!segment.trim()) continue
      range.setStart(t, index)
      range.setEnd(t, index + segment.length)
      const r = range.getClientRects()[0]
      if (!r) continue
      const asc = m.fontBoundingBoxAscent, desc = m.fontBoundingBoxDescent
      glyphs.push({
        ch: segment, color: cs.color, font,
        x: Math.round(r.left - o.left),
        y: Math.round(r.top - o.top + (r.height - asc - desc) / 2 + asc),
      })
    }
  }
  const height = Math.ceil(o.height)
  probe.replaceChildren()
  return { height, glyphs }
}

function fontUses(docs: Node[]) {
  const uses = new Map<string, string>()
  const add = (id: string, t: string) => uses.set(id, (uses.get(id) ?? '') + t)
  for (const d of docs) {
    add(d.attrs.font, '')
    d.descendants((n) => { if (n.isText) add(n.marks[0]?.attrs.font ?? d.attrs.font, n.text!) })
  }
  return uses
}
export const usedFonts = (p: Project) => [...fontUses([safeDoc(p.body), safeDoc(p.source)]).keys()]

function safeDoc(j: DocJSON) {
  try { return parseDoc(j) } catch { return schema.node('doc', null, [schema.node('paragraph')]) }
}

export async function layoutText(p: Project): Promise<TextLayout> {
  const L = p.layout
  const body = safeDoc(p.body), source = safeDoc(p.source)
  await ensureFonts(fontUses(L.showSource ? [body, source] : [body]))
  const inner = Math.max(10, L.width - L.padL - L.padR)
  const b = measure(body, inner)
  const s = L.showSource ? measure(source, inner) : null
  const photoH = photoHeight(p)
  const top = photoH + (photoH ? L.gap : 0)
  const bodyY = top + L.padT
  const auto = L.padT + b.height + (s ? L.sourceGap + s.height : 0) + L.padB
  const textH = Math.max(1, Math.round(L.textAuto ? auto : L.textH))
  const totalH = top + textH
  // 높이를 직접 정하면 출처는 바닥에 붙인다.
  const sourceY = s ? (L.textAuto ? bodyY + b.height + L.sourceGap : totalH - L.padB - s.height) : totalH
  return { width: L.width, photoH, bodyY, sourceY, totalH, body: b, source: s }
}

/** 사진 아래 전체(배경 + 글자)를 1:1 픽셀로 그린다. */
export function drawText(p: Project, g: TextLayout): ImageData {
  const W = g.width, H = g.totalH - g.photoH
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const x = c.getContext('2d', { willReadFrequently: true })!
  const put = (b: Block, y0: number) => {
    x.textBaseline = 'alphabetic'
    for (const gl of b.glyphs) {
      x.font = gl.font
      x.fillStyle = gl.color
      x.fillText(gl.ch, gl.x + p.layout.padL, gl.y + y0 - g.photoH)
    }
  }
  put(g.body, g.bodyY)
  if (g.source) put(g.source, g.sourceY)
  if (p.layout.jagged) {
    const d = x.getImageData(0, 0, W, H)
    for (let i = 3; i < d.data.length; i += 4) d.data[i] = d.data[i] > 95 ? 255 : 0
    x.putImageData(d, 0, 0)
  }
  x.globalCompositeOperation = 'destination-over'
  x.fillStyle = p.layout.bg
  x.fillRect(0, 0, W, H)
  return x.getImageData(0, 0, W, H)
}
