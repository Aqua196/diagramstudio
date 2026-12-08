// 命令历史（SPEC §4）：produceWithPatches 收补丁/逆补丁入栈；
// 相同 coalesceKey 且间隔 <600ms 合并；上限 200 条；撤销按钮提示展示 label。
import { applyPatches, enablePatches, produceWithPatches, type Patch } from 'immer'
import type { DiagramDoc } from '../model/types'
import type { Command } from './command'

enablePatches()

export const HISTORY_LIMIT = 200
export const COALESCE_WINDOW_MS = 600

export interface HistoryEntry {
  label: string
  coalesceKey?: string
  patches: Patch[]
  inversePatches: Patch[]
  at: number
  groups: HistoryGroup[]
}

type Path = Patch['path']
type Guard = { path: Path; before: unknown; after: unknown }
interface HistoryGroup {
  patches: Patch[]
  inversePatches: Patch[]
  guards: Guard[]
}

/** 纯数据结构的历史栈：由 documentStore 持有并序列化进出 */
export interface HistoryState {
  past: HistoryEntry[]
  future: HistoryEntry[]
  remoteBoundary?: boolean
}

export function emptyHistory(): HistoryState {
  return { past: [], future: [] }
}

export interface ExecuteResult {
  doc: DiagramDoc
  history: HistoryState
}

function atPath(doc: DiagramDoc, path: Path): unknown {
  let current: unknown = doc
  for (const key of path) {
    if (current === null || typeof current !== 'object' || !Object.hasOwn(current, key)) {
      return undefined
    }
    current = (current as Record<string | number, unknown>)[key]
  }
  return current
}

function equal(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) return false
  const aa = a as Record<string, unknown>
  const bb = b as Record<string, unknown>
  const keys = Object.keys(aa)
  return (
    keys.length === Object.keys(bb).length &&
    keys.every((k) => Object.hasOwn(bb, k) && equal(aa[k], bb[k]))
  )
}

function isContent(p: Patch): boolean {
  return p.path.length !== 1 || p.path[0] !== 'updatedAt'
}

function makeGuards(doc: DiagramDoc, next: DiagramDoc, patches: Patch[]): Guard[] {
  const unique = new Map<string, Guard>()
  for (const { path } of patches.filter(isContent)) {
    // 数组补丁用位置索引；若同伴改过这个数组，不能误操作了其他成员。
    let end = 1
    while (end < path.length) {
      const parent = path.slice(0, end)
      if (Array.isArray(atPath(doc, parent)) || Array.isArray(atPath(next, parent))) break
      end++
    }
    const target = path.slice(0, end)
    unique.set(JSON.stringify(target), {
      path: target,
      before: atPath(doc, target),
      after: atPath(next, target),
    })
  }
  return [...unique.values()]
}

/** 执行一条命令，返回新文档与新历史 */
export function executeCommand(
  doc: DiagramDoc,
  history: HistoryState,
  cmd: Command,
  now = Date.now(),
): ExecuteResult {
  const [next, patches, inversePatches] = produceWithPatches(doc, (draft) => {
    cmd.apply(draft)
    draft.updatedAt = now
  })
  // 时钟前进不算编辑；否则无效操作也会清空重做栈并触发保存、协作广播。
  const changed = patches.some(isContent)
  if (!changed) return { doc, history }

  const group = { patches, inversePatches, guards: makeGuards(doc, next, patches) }
  const past = [...history.past]
  const top = past[past.length - 1]
  if (
    top &&
    !history.remoteBoundary &&
    (cmd.mergeWithPrevious === true ||
      (cmd.coalesceKey !== undefined &&
        top.coalesceKey === cmd.coalesceKey &&
        now - top.at < COALESCE_WINDOW_MS))
  ) {
    // 合并：正补丁追加在后，逆补丁前插（撤销时先还原后发生的改动），label 保留首条
    past[past.length - 1] = {
      ...top,
      patches: [...top.patches, ...patches],
      inversePatches: [...inversePatches, ...top.inversePatches],
      at: now,
      groups: [...top.groups, group],
    }
  } else {
    past.push({
      label: cmd.label,
      coalesceKey: cmd.coalesceKey,
      patches,
      inversePatches,
      at: now,
      groups: [group],
    })
    if (past.length > HISTORY_LIMIT) past.shift()
  }
  return { doc: next, history: { past, future: [] } }
}

function wouldStrandConnections(after: DiagramDoc, removed: Set<string>): boolean {
  if (!removed.size) return false
  return (
    Object.values(after.edges).some((e) => removed.has(e.source) || removed.has(e.target)) ||
    (after.type === 'mindmap' &&
      Object.values(after.nodes).some(
        (n) => typeof n.data.parentId === 'string' && removed.has(n.data.parentId),
      ))
  )
}

function replay(doc: DiagramDoc, entry: HistoryEntry, undo: boolean): DiagramDoc | null {
  let next = doc
  const deleted = new Set<string>()
  const groups = undo ? [...entry.groups].reverse() : entry.groups
  for (const group of groups) {
    if (group.guards.some((g) => !equal(atPath(next, g.path), undo ? g.after : g.before)))
      return null
    const patches = undo ? group.inversePatches : group.patches
    for (const p of patches) {
      if (p.op === 'remove' && p.path[0] === 'nodes' && p.path.length === 2) {
        deleted.add(String(p.path[1]))
      }
    }
    try {
      next = applyPatches(next, patches)
    } catch {
      return null
    }
  }
  for (const id of deleted) if (next.nodes[id]) deleted.delete(id)
  return wouldStrandConnections(next, deleted) ? null : next
}

function step(doc: DiagramDoc, history: HistoryState, undo: boolean): ExecuteResult {
  const from = undo ? history.past : history.future
  for (let i = from.length - 1; i >= 0; i--) {
    const entry = from[i]
    const next = replay(doc, entry, undo)
    if (!next) continue
    const kept = from.slice(0, i)
    return {
      doc: next,
      history: undo
        ? { past: kept, future: [...history.future, entry] }
        : { past: [...history.past, entry], future: kept },
    }
  }
  if (from.length === 0) return { doc, history }
  return { doc, history: undo ? { ...history, past: [] } : { ...history, future: [] } }
}

export function undoCommand(doc: DiagramDoc, history: HistoryState): ExecuteResult {
  return step(doc, history, true)
}

export function redoCommand(doc: DiagramDoc, history: HistoryState): ExecuteResult {
  return step(doc, history, false)
}

export function undoLabel(history: HistoryState): string | null {
  return history.past[history.past.length - 1]?.label ?? null
}

export function redoLabel(history: HistoryState): string | null {
  return history.future[history.future.length - 1]?.label ?? null
}
