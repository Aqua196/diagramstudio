// 文档唯一真相源（IMPL_CONTRACT §3）：一切文档修改经 execute(command)。
// 组件必须用选择器订阅，禁止取整个 store。
import { create } from 'zustand'
import type { Command } from '@/core/commands/command'
import {
  emptyHistory,
  executeCommand,
  redoCommand,
  redoLabel,
  undoCommand,
  undoLabel,
  type HistoryState,
} from '@/core/commands/history'
import { createDoc } from '@/core/model/factories'
import type { DiagramDoc } from '@/core/model/types'

export interface DocumentStore {
  doc: DiagramDoc
  history: HistoryState
  canUndo: boolean
  canRedo: boolean
  undoLabel: string | null
  redoLabel: string | null
  /** 最近一次文档变更的来源：自动布局据此决定是否跟随合并（B1） */
  lastChange: 'execute' | 'undo' | 'redo' | 'set' | 'remote'
  execute: (cmd: Command) => void
  undo: () => void
  redo: () => void
  /** 载入/导入/协作远端写入：不进历史；resetHistory=false 时保留本地历史（协作）；remote=true 表示来自远端，不再回播 */
  setDoc: (doc: DiagramDoc, opts?: { resetHistory?: boolean; remote?: boolean }) => void
}

/** 协作钩子（collabStore 注册）：本地文档变更后广播，避免循环依赖 */
let collabBroadcast: ((doc: DiagramDoc) => void) | null = null
export function setCollabBroadcast(fn: ((doc: DiagramDoc) => void) | null): void {
  collabBroadcast = fn
}

function derive(history: HistoryState) {
  return {
    history,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    undoLabel: undoLabel(history),
    redoLabel: redoLabel(history),
  }
}

export const useDocumentStore = create<DocumentStore>()((set, get) => ({
  doc: createDoc('flowchart'),
  history: emptyHistory(),
  canUndo: false,
  canRedo: false,
  undoLabel: null,
  redoLabel: null,
  lastChange: 'set',

  execute: (cmd) => {
    const { doc, history } = get()
    const r = executeCommand(doc, history, cmd)
    if (r.doc === doc && r.history === history) return
    set({ doc: r.doc, lastChange: 'execute', ...derive(r.history) })
    collabBroadcast?.(r.doc)
  },

  undo: () => {
    const { doc, history } = get()
    const r = undoCommand(doc, history)
    if (r.doc === doc && r.history === history) return
    set({ doc: r.doc, lastChange: 'undo', ...derive(r.history) })
    if (r.doc !== doc) collabBroadcast?.(r.doc)
  },

  redo: () => {
    const { doc, history } = get()
    const r = redoCommand(doc, history)
    if (r.doc === doc && r.history === history) return
    set({ doc: r.doc, lastChange: 'redo', ...derive(r.history) })
    if (r.doc !== doc) collabBroadcast?.(r.doc)
  },

  setDoc: (doc, opts) => {
    const history =
      opts?.resetHistory === false
        ? { ...get().history, remoteBoundary: opts.remote || get().history.remoteBoundary }
        : emptyHistory()
    set({ doc, lastChange: opts?.remote ? 'remote' : 'set', ...derive(history) })
    if (!opts?.remote) collabBroadcast?.(doc)
  },
}))

// 调试桥（性能/e2e 测试用 window.__ds）：仅开发或显式 VITE_DS_DEBUG=1 时安装，
// 静态条件保证生产构建被 tree-shake（A6）
if (import.meta.env.DEV || import.meta.env.VITE_DS_DEBUG === '1') {
  void import('./debugBridge').then((m) => m.installDebugBridge())
}
