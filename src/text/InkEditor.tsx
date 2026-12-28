import { baseKeymap } from 'prosemirror-commands'
import { history, redo, undo } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import { EditorState, Plugin } from 'prosemirror-state'
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view'
import { useEffect, useRef } from 'react'
import type { DocJSON, TextAttrs } from '../types.ts'
import { baseCss, parseDoc, plainSlice, schema } from './schema.ts'
import { makeDoc } from '../model.ts'

/** 색상 코드 칸처럼 다른 입력란으로 초점이 옮겨가도 고른 글자가 보이게 한다. */
const keepSelection = new Plugin({
  props: {
    decorations: (s) =>
      s.selection.empty ? null : DecorationSet.create(s.doc, [Decoration.inline(s.selection.from, s.selection.to, { class: 'picked' })]),
  },
})

interface Props {
  doc: DocJSON
  label: string
  onView: (v: EditorView | null) => void
  onChange: (doc: DocJSON) => void
  onSelect: () => void
  onFocus: () => void
  onExit: () => void
}

/** 확대했거나 폰에서 편집할 때 커서가 화면 밖으로 나가지 않게 한다. */
export function revealCaret() {
  const s = getSelection()
  if (!s?.rangeCount || !s.focusNode) return
  const el = s.focusNode instanceof Element ? s.focusNode : s.focusNode.parentElement
  const box = el?.closest('.ProseMirror') && el.closest('.scroll')
  if (!box) return
  const range = document.createRange()
  range.setStart(s.focusNode, s.focusOffset)
  let r = range.getBoundingClientRect()
  if (!r.height) r = el!.getBoundingClientRect()
  const b = box.getBoundingClientRect(), m = 14
  if (r.bottom > b.bottom - m) box.scrollTop += r.bottom - b.bottom + m
  else if (r.top < b.top + m) box.scrollTop -= b.top + m - r.top
}

/** 결과물의 대사 영역 위에 그대로 얹히는 편집기. 작업마다 새로 마운트한다(key). */
export function InkEditor(props: Props) {
  const host = useRef<HTMLDivElement>(null)
  const cb = useRef(props)
  useEffect(() => { cb.current = props })

  useEffect(() => {
    let doc
    try { doc = parseDoc(cb.current.doc) } catch { doc = parseDoc(makeDoc([''])) }
    const view: EditorView = new EditorView(host.current, {
      state: EditorState.create({
        schema, doc,
        plugins: [
          history(),
          keymap({
            'Mod-z': undo, 'Mod-y': redo, 'Mod-Shift-z': redo,
            Escape: () => { cb.current.onExit(); return true },
          }),
          keymap(baseKeymap),
          keepSelection,
        ],
      }),
      attributes: (s) => ({
        class: 'ink', style: baseCss(s.doc.attrs as TextAttrs), spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off',
        role: 'textbox', 'aria-multiline': 'true', 'aria-label': cb.current.label,
      }),
      clipboardTextSerializer: (s) => s.content.textBetween(0, s.content.size, '\n'),
      handlePaste(v, e) {
        // 이 편집기에서 복사한 것만 서식을 살리고, 나머지는 글자 그대로 넣는다.
        if (e.clipboardData?.getData('text/html').includes('data-pm-slice')) return false
        const text = e.clipboardData?.getData('text/plain')
        if (!text) return false
        const marks = v.state.storedMarks ?? v.state.selection.$from.marks()
        v.dispatch(v.state.tr.replaceSelection(plainSlice(text, marks)).scrollIntoView())
        return true
      },
      handleDOMEvents: { focus: () => { cb.current.onFocus(); return false } },
      handleScrollToSelection: () => { revealCaret(); return true },
      dispatchTransaction(tr) {
        view.updateState(view.state.apply(tr))
        if (tr.docChanged) cb.current.onChange(view.state.doc.toJSON() as DocJSON)
        cb.current.onSelect()
      },
    })
    cb.current.onView(view)
    return () => { cb.current.onView(null); view.destroy() }
  }, [])

  return <div ref={host} className="ink-host" />
}
