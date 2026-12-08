// 节点文字行内编辑（SPEC §5）：Enter 提交、Shift+Enter 换行、Esc 取消、失焦提交。
// 编辑框就长在形状自己的文字位里（插件渲染时把它放在原本显示文字的地方）：字号、字重、颜色、
// 对齐与形状的内边距都和平时显示一致，随节点一起移动和缩放——改的是哪个形状一眼可见，
// 而不是盖一个统一的白色方框上去。
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { emit, EV } from '@/core/events'
import { registerNodeTextDraft } from '@/features/shell/docs/draftText'
import { updateNodeText } from '@/core/commands/ops'
import type { DiagramNode } from '@/core/model/types'
import { useDocumentStore } from '@/store/documentStore'
import { useUiStore } from '@/store/uiStore'
import { zh } from '@/i18n/zh'

/** textarea 高度跟着内容走，在文字位里垂直居中；超出文字位时滚动 */
function fit(el: HTMLTextAreaElement | null): void {
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
}

export function NodeTextEditor({ node, onDone }: { node: DiagramNode; onDone: () => void }) {
  const setTextEditing = useUiStore((s) => s.setTextEditing)
  const [value, setValue] = useState(node.text)
  const ref = useRef<HTMLTextAreaElement>(null)
  const [docId] = useState(() => useDocumentStore.getState().doc.id)
  const latest = useRef({ value: node.text, submitted: node.text, composing: false, ended: false })

  const submitDraft = useCallback(() => {
    const draft = latest.current
    const store = useDocumentStore.getState()
    if (
      draft.ended ||
      draft.value === draft.submitted ||
      store.doc.id !== docId ||
      !store.doc.nodes[node.id]
    )
      return
    draft.submitted = draft.value
    store.execute(updateNodeText(node.id, draft.value))
  }, [docId, node.id])

  useLayoutEffect(() => fit(ref.current), [value])
  useLayoutEffect(() => {
    ref.current?.focus({ preventScroll: true })
    ref.current?.select()
    const unregister = registerNodeTextDraft(submitDraft)
    return () => {
      unregister()
      // 虚拟化卸载时也提交已确认的文字，不向别的文档写入。
      submitDraft()
    }
  }, [submitDraft])

  const close = () => {
    latest.current.ended = true
    setTextEditing(false)
    onDone()
  }
  const commit = () => {
    submitDraft()
    close()
  }

  return (
    <textarea
      ref={ref}
      className="ds-text-editor nodrag nopan nowheel"
      rows={1}
      value={value}
      aria-label={zh.toolbar.editText}
      placeholder={zh.canvas.textPlaceholder}
      style={{ textAlign: node.style.align }}
      onChange={(e) => {
        const text = e.currentTarget.value
        setValue(text)
        if (!latest.current.composing) latest.current.value = text
      }}
      onCompositionStart={() => {
        latest.current.composing = true
      }}
      onCompositionEnd={(e) => {
        const text = e.currentTarget.value
        latest.current.composing = false
        latest.current.value = text
        setValue(text)
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation()
        const composing = latest.current.composing || e.nativeEvent.isComposing
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault()
          if (!composing) emit(EV.SAVE)
        } else if (!composing && e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault()
          commit()
        } else if (!composing && e.key === 'Escape') {
          e.preventDefault()
          close()
        }
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    />
  )
}
