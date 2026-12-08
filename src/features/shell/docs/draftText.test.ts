import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { addNode } from '@/core/commands/ops'
import { emit, EV } from '@/core/events'
import { DOCS_KEY, getStoredDoc, saveDoc } from '@/core/io/persist'
import { createDoc, createNode } from '@/core/model/factories'
import { useDocumentStore } from '@/store/documentStore'
import { useUiStore } from '@/store/uiStore'
import { flushNodeTextDraft, registerNodeTextDraft } from './draftText'
import { useDocEvents } from './useDocEvents'

it('清理旧文本编辑器不会移除当前编辑器的草稿提交器', () => {
  const old = vi.fn()
  const next = vi.fn()
  const removeOld = registerNodeTextDraft(old)
  const removeNext = registerNodeTextDraft(next)
  try {
    removeOld()
    flushNodeTextDraft()
    expect(next).toHaveBeenCalledOnce()
    expect(old).not.toHaveBeenCalled()
  } finally {
    removeNext()
  }
})

it('删除活动文档后，下一次 pagehide 或自动保存都不会复活文档或保存占位图', () => {
  vi.useFakeTimers()
  localStorage.clear()
  const doc = createDoc('flowchart')
  saveDoc(doc)
  const { setDoc } = useDocumentStore.getState()
  setDoc(doc)
  useUiStore.getState().setRoute('editor')
  const { unmount } = renderHook(() => useDocEvents())
  try {
    act(() => {
      useDocumentStore.getState().execute(addNode(createNode('process', { x: 0, y: 0 })))
      emit(EV.DELETE_DOC, { id: doc.id })
      window.dispatchEvent(new Event('pagehide'))
      vi.advanceTimersByTime(600)
    })
    expect(getStoredDoc(doc.id)).toBeNull()
    expect(JSON.parse(localStorage.getItem(DOCS_KEY)!)).toEqual({})
  } finally {
    unmount()
    localStorage.clear()
    vi.useRealTimers()
  }
})
