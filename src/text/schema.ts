import { Fragment, Mark, Node, Schema, Slice } from 'prosemirror-model'
import type { EditorState, Transaction } from 'prosemirror-state'
import { TextSelection } from 'prosemirror-state'
import { fontStack } from '../fonts.ts'
import { TEXT_DEFAULT, clamp } from '../model.ts'
import type { Align, DocJSON, TextAttrs } from '../types.ts'

type InkKey = 'color' | 'font' | 'size' | 'spacing'
type InkAttrs = Partial<Record<InkKey, string | number | null>>
export type StylePatch = Partial<TextAttrs>
export type Target = 'selection' | 'line' | 'all'

export const isHex = (s: unknown): s is string => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s)
const num = (v: unknown, a: number, b: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, a, b) : d)

const inkCss = (a: InkAttrs) =>
  [
    isHex(a.color) && `color:${a.color}`,
    a.font && `font-family:${fontStack(String(a.font))}`,
    a.size != null && `font-size:${num(a.size, 4, 200, 15)}px`,
    a.spacing != null && `letter-spacing:${num(a.spacing, -20, 60, 0)}px`,
  ].filter(Boolean).join(';')

export const baseCss = (a: TextAttrs) =>
  inkCss(a as InkAttrs) + `;line-height:${num(a.lineHeight, 0.5, 6, 1.6)};text-align:${a.align}`

export const schema = new Schema({
  nodes: {
    doc: {
      content: 'paragraph+',
      attrs: Object.fromEntries(Object.entries(TEXT_DEFAULT).map(([k, v]) => [k, { default: v }])),
    },
    paragraph: {
      content: 'text*',
      attrs: { align: { default: null }, lineHeight: { default: null } },
      parseDOM: [{
        tag: 'p',
        preserveWhitespace: 'full',
        getAttrs: (el) => ({
          align: (el as HTMLElement).dataset.align || null,
          lineHeight: Number((el as HTMLElement).dataset.lh) || null,
        }),
      }],
      toDOM: (n) => {
        const { align, lineHeight } = n.attrs
        const at: Record<string, string> = {}
        const css: string[] = []
        if (['left', 'center', 'right'].includes(align)) { at['data-align'] = align; css.push(`text-align:${align}`) }
        if (typeof lineHeight === 'number') { at['data-lh'] = String(lineHeight); css.push(`line-height:${num(lineHeight, 0.5, 6, 1.6)}`) }
        if (css.length) at.style = css.join(';')
        return ['p', at, 0]
      },
    },
    text: {},
  },
  marks: {
    ink: {
      attrs: { color: { default: null }, font: { default: null }, size: { default: null }, spacing: { default: null } },
      parseDOM: [{ tag: 'span[data-ink]', getAttrs: (el) => { try { return JSON.parse((el as HTMLElement).dataset.ink!) } catch { return false } } }],
      toDOM: (m) => ['span', { style: inkCss(m.attrs), 'data-ink': JSON.stringify(m.attrs), 'data-font': m.attrs.font ?? '' }, 0],
    },
  },
})
const ink = schema.marks.ink
const INK: InkKey[] = ['color', 'font', 'size', 'spacing']

export function parseDoc(j: DocJSON): Node {
  const n = Node.fromJSON(schema, j)
  n.check()
  return n
}

/** 붙여넣은 글을 한 글자도 바꾸지 않고 줄 단위 문단으로 옮긴다. */
export function plainSlice(text: string, marks: readonly Mark[] = []): Slice {
  const ps = text.split(/\r\n|\r|\n/).map((l) => schema.nodes.paragraph.create(null, l ? schema.text(l, marks) : null))
  return new Slice(Fragment.from(ps), 1, 1)
}

export const targetOf = (s: EditorState, editing: boolean): Target =>
  !s.selection.empty ? 'selection' : editing ? 'line' : 'all'

export function applyStyle(state: EditorState, patch: StylePatch, target: Target): Transaction {
  const tr = state.tr
  const inkPatch = Object.fromEntries(Object.entries(patch).filter(([k]) => INK.includes(k as InkKey))) as InkAttrs
  const paraPatch = Object.fromEntries(Object.entries(patch).filter(([k]) => !INK.includes(k as InkKey)))
  const hasInk = Object.keys(inkPatch).length > 0
  const { $from, $to } = state.selection
  let from = state.selection.from, to = state.selection.to
  if (target === 'line') { from = $from.start(); to = $to.end() }
  if (target === 'all') {
    from = 0; to = state.doc.content.size
    for (const [k, v] of Object.entries(patch)) tr.setDocAttribute(k, v)
  }
  const cleared = Object.fromEntries(Object.keys(inkPatch).map((k) => [k, null]))
  const upd = (marks: readonly Mark[]) => {
    const cur = ink.isInSet(marks)?.attrs ?? {}
    return { ...cur, ...(target === 'all' ? cleared : inkPatch) }
  }
  state.doc.nodesBetween(from, to, (n, pos) => {
    if (n.isText && hasInk) {
      const a = Math.max(from, pos), b = Math.min(to, pos + n.nodeSize)
      const next = upd(n.marks)
      if (a < b) {
        if (Object.values(next).some((v) => v != null)) tr.addMark(a, b, ink.create(next))
        else tr.removeMark(a, b, ink)
      }
    }
    if (n.type.name === 'paragraph')
      for (const [k, v] of Object.entries(paraPatch)) tr.setNodeAttribute(pos, k, target === 'all' ? null : v)
  })
  if (hasInk && target === 'line' && $from.parent.content.size === 0)
    tr.setStoredMarks([ink.create(upd(state.storedMarks ?? []))])
  return tr
}

/** 패널에 보여 줄 현재 모양 */
export function currentStyle(state: EditorState, target: Target): TextAttrs {
  const base = state.doc.attrs as TextAttrs
  if (target === 'all') return base
  const { $from, from, to } = state.selection
  let marks: readonly Mark[] = state.storedMarks ?? $from.marks()
  if (target === 'selection') {
    let found: readonly Mark[] | null = null
    state.doc.nodesBetween(from, to, (n) => { if (n.isText && !found) found = n.marks })
    marks = found ?? marks
  }
  const own = Object.fromEntries(Object.entries(ink.isInSet(marks)?.attrs ?? {}).filter(([, v]) => v != null))
  const p = $from.parent.attrs as { align: Align | null; lineHeight: number | null }
  return { ...base, ...own, align: p.align ?? base.align, lineHeight: p.lineHeight ?? base.lineHeight }
}

/** 커서 주변의 단어·문장·줄 또는 전체를 고른다. */
export function selectUnit(state: EditorState, unit: 'word' | 'sentence' | 'line' | 'all'): Transaction {
  const { $from } = state.selection
  const start = $from.start()
  const text = $from.parent.textContent
  const at = $from.parentOffset
  let a = 0, b = text.length
  if (unit === 'all') return state.tr.setSelection(TextSelection.create(state.doc, 1, state.doc.content.size - 1))
  if (unit !== 'line') {
    const re = unit === 'word' ? /\S+/g : /[^.!?…~]+[.!?…~"'”’^]*\s*|[.!?…~"'”’^]+\s*/g
    for (const m of text.matchAll(re)) {
      if (m.index <= at && at <= m.index + m[0].length) { a = m.index; b = m.index + m[0].trimEnd().length }
      if (at < m.index + m[0].length) break
    }
  }
  return state.tr.setSelection(TextSelection.create(state.doc, start + a, start + b))
}
