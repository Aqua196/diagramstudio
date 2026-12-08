import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CollabAdapter } from '@/core/collab/adapter'
import { createDoc } from '@/core/model/factories'
import { saveDoc } from '@/core/io/persist'
import { useDocumentStore } from './documentStore'
import { useUiStore } from './uiStore'
import { useCollabStore } from './collabStore'
import { openDocInEditor, showHome } from '@/features/shell/docs/docNav'

const adapter = vi.hoisted(() => ({
  join: vi.fn<CollabAdapter['join']>(),
  leave: vi.fn(),
  pushLocal: vi.fn(),
  pushCursor: vi.fn(),
}))
vi.mock('@/core/collab/yjs', () => ({ createCollabAdapter: () => adapter }))
vi.mock('@/features/shell/transition', () => ({ pageTransition: (apply: () => void) => apply() }))

function localEditor() {
  const doc = createDoc('flowchart', '当前测试图')
  saveDoc(doc)
  useDocumentStore.getState().setDoc(doc)
  useUiStore.getState().setRoute('editor')
  return doc
}

async function join() {
  useCollabStore.getState().join('fixture-room')
  await vi.dynamicImportSettled()
  expect(adapter.join).toHaveBeenCalledTimes(1)
  return adapter.join.mock.calls[0][0].callbacks
}

beforeEach(() => {
  vi.resetAllMocks()
  useCollabStore.getState().leave()
  localStorage.clear()
  window.history.replaceState({ ds: 'editor' }, '', '/?room=fixture-room')
  vi.resetAllMocks()
})

describe('文档导航结束当前协作会话（仅替身适配器）', () => {
  it('回首页前退出，且清除地址栏房间参数但保留历史状态', async () => {
    localEditor()
    await join()
    adapter.leave.mockImplementation(() => {
      expect(useUiStore.getState().route).toBe('editor')
    })
    showHome()
    expect(adapter.leave).toHaveBeenCalledTimes(1)
    expect(useUiStore.getState().route).toBe('home')
    expect(useCollabStore.getState()).toMatchObject({ room: null, status: 'off', peers: [] })
    expect(new URL(window.location.href).searchParams.has('room')).toBe(false)
    expect(window.history.state).toEqual({ ds: 'editor' })
  })

  it('编辑器换文档前先关闭旧会话', async () => {
    const prev = localEditor()
    const next = createDoc('flowchart', '另一个测试图')
    await join()
    adapter.leave.mockImplementation(() => {
      expect(useDocumentStore.getState().doc.id).toBe(prev.id)
    })
    openDocInEditor(next)
    expect(adapter.leave).toHaveBeenCalledTimes(1)
    expect(useDocumentStore.getState().doc.id).toBe(next.id)
    expect(useCollabStore.getState().room).toBeNull()
  })

  it('停止会话后旧回调不能恢复连接状态或修改当前文档', async () => {
    const doc = localEditor()
    const callbacks = await join()
    useCollabStore.getState().leave()
    callbacks.onStatus('connected')
    callbacks.onPeers([{ clientId: 1, name: '测试', color: '#000' }])
    callbacks.onRemoteDoc({ ...doc, title: '旧状态' })
    expect(useCollabStore.getState()).toMatchObject({ room: null, status: 'off', peers: [] })
    expect(useDocumentStore.getState().doc).toBe(doc)
  })

  it('延迟装载协作组件时先退出，不发起连接', async () => {
    localEditor()
    useCollabStore.getState().join('fixture-room')
    useCollabStore.getState().leave()
    await vi.dynamicImportSettled()
    expect(adapter.join).not.toHaveBeenCalled()
  })
})
