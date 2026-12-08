import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addNode } from '@/core/commands/ops'
import { createDoc, createNode } from '@/core/model/factories'
import { getStoredDoc, saveDoc } from '@/core/io/persist'
import { useDocumentStore } from '@/store/documentStore'
import { useUiStore } from '@/store/uiStore'
import { useDocEvents } from './useDocEvents'

function edit() {
  const doc = createDoc('flowchart')
  saveDoc(doc)
  useDocumentStore.getState().setDoc(doc)
  useUiStore.getState().setRoute('editor')
  const mounted = renderHook(() => useDocEvents())
  const node = createNode('process', { x: 0, y: 0 })
  act(() => useDocumentStore.getState().execute(addNode(node)))
  return { doc, node, ...mounted }
}

describe('编辑器离开页面前的自动保存', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it.each(['pagehide', 'hidden'] as const)('防抖期间 %s 立即存盘，计时器不重复写入', (kind) => {
    const { doc, node, unmount } = edit()
    expect(getStoredDoc(doc.id)?.zOrder).toEqual([])
    const writes = vi.spyOn(Storage.prototype, 'setItem')
    act(() => {
      if (kind === 'pagehide') window.dispatchEvent(new Event('pagehide'))
      else {
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
        document.dispatchEvent(new Event('visibilitychange'))
      }
    })
    expect(getStoredDoc(doc.id)?.zOrder).toEqual([node.id])
    const count = writes.mock.calls.length
    act(() => vi.advanceTimersByTime(1000))
    expect(writes).toHaveBeenCalledTimes(count)
    unmount()
  })

  it('回到首页的旧计时器不能重新写入已离开的文档', () => {
    const { doc, unmount } = edit()
    act(() => useUiStore.getState().setRoute('home'))
    act(() => {
      window.dispatchEvent(new Event('pagehide'))
      vi.advanceTimersByTime(1000)
    })
    expect(getStoredDoc(doc.id)?.zOrder).toEqual([])
    unmount()
  })
})
