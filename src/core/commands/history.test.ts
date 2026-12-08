import { describe, expect, it } from 'vitest'
import { addNode, moveNodesBy, updateNodeText } from './ops'
import {
  emptyHistory,
  executeCommand,
  HISTORY_LIMIT,
  redoCommand,
  redoLabel,
  undoCommand,
  undoLabel,
} from './history'
import { createDoc, createNode } from '../model/factories'

function docWithNode() {
  const doc = createDoc('flowchart')
  const n = createNode('process', { x: 0, y: 0 })
  const r = executeCommand(doc, emptyHistory(), addNode(n))
  return { doc: r.doc, history: r.history, n }
}

describe('命令历史', () => {
  it('execute 入栈并可撤销/重做', () => {
    const { doc, history, n } = docWithNode()
    const moved = executeCommand(doc, history, moveNodesBy([n.id], 10, 20))
    expect(moved.doc.nodes[n.id].position).toEqual({ x: 10, y: 20 })

    const undone = undoCommand(moved.doc, moved.history)
    expect(undone.doc.nodes[n.id].position).toEqual({ x: 0, y: 0 })
    expect(undoLabel(undone.history)).toBe('添加节点')
    expect(redoLabel(undone.history)).toBe('移动元素')

    const redone = redoCommand(undone.doc, undone.history)
    expect(redone.doc.nodes[n.id].position).toEqual({ x: 10, y: 20 })
  })

  it('相同 coalesceKey 且 <600ms 合并为一条', () => {
    const { doc, history, n } = docWithNode()
    let r = executeCommand(doc, history, updateNodeText(n.id, '你'), 1000)
    r = executeCommand(r.doc, r.history, updateNodeText(n.id, '你好'), 1300)
    r = executeCommand(r.doc, r.history, updateNodeText(n.id, '你好世界'), 2000) // 超窗 → 新条目
    expect(r.history.past.length).toBe(3) // addNode + 合并条 + 新条
    const u1 = undoCommand(r.doc, r.history)
    expect(u1.doc.nodes[n.id].text).toBe('你好')
    const u2 = undoCommand(u1.doc, u1.history)
    expect(u2.doc.nodes[n.id].text).toBe('')
  })

  it('历史上限 200 条，超出丢弃最旧', () => {
    const { doc, history, n } = docWithNode()
    let h = history
    let d = doc
    for (let i = 0; i < HISTORY_LIMIT + 10; i++) {
      const r = executeCommand(d, h, moveNodesBy([n.id], 1, 0), i * 1000)
      d = r.doc
      h = r.history
    }
    expect(h.past.length).toBe(HISTORY_LIMIT)
  })

  it('无实质改动的命令不入栈', () => {
    const { doc, history } = docWithNode()
    const r = executeCommand(doc, history, moveNodesBy(['ghost'], 1, 1))
    expect(r.history.past.length).toBe(1)
    expect(r.doc).toBe(doc)
  })

  it('隔了一秒的无效移动既不改时间戳，也不丢掉刚撤销的操作', () => {
    const { doc, history, n } = docWithNode()
    const moved = executeCommand(doc, history, moveNodesBy([n.id], 12, 4), doc.updatedAt + 20)
    expect(moved.doc.updatedAt).toBe(doc.updatedAt + 20)
    const undone = undoCommand(moved.doc, moved.history)
    const noop = executeCommand(
      undone.doc,
      undone.history,
      moveNodesBy(['ghost'], 1, 0),
      doc.updatedAt + 1000,
    )
    expect(noop.doc).toBe(undone.doc)
    expect(noop.history).toBe(undone.history)
    expect(redoCommand(noop.doc, noop.history).doc.nodes[n.id].position).toEqual({ x: 12, y: 4 })
  })

  it('空栈 undo/redo 是安全的', () => {
    const { doc, history } = docWithNode()
    const r = undoCommand(doc, emptyHistory())
    expect(r.doc).toBe(doc)
    const r2 = redoCommand(doc, history)
    expect(r2.doc).toBe(doc)
  })
})

import { bringToFront, resizeNode, sendToBack, setDocTitle, setNodePositions } from './ops'

function setupPeerHistory() {
  const doc = createDoc('flowchart')
  const node = createNode('process', { x: 0, y: 0 })
  const base = executeCommand(doc, emptyHistory(), addNode(node), 1)
  const renamed = executeCommand(base.doc, base.history, setDocTitle('新文件名'), 1000)
  const edited = executeCommand(
    renamed.doc,
    renamed.history,
    updateNodeText(node.id, '本地文字'),
    2000,
  )
  return { doc, node, base, renamed, edited }
}

describe('协作中的历史与无效命令', () => {
  it('同伴已删除节点，撤销跳过冲突并继续较早的改名', () => {
    const { doc, edited } = setupPeerHistory()
    const remote = { ...edited.doc, nodes: {}, zOrder: [] }
    const undone = undoCommand(remote, edited.history)
    expect(undone.doc.title).toBe(doc.title)
    expect(undone.doc.nodes).toEqual({})
    const redone = redoCommand(undone.doc, undone.history)
    expect(redone.doc.title).toBe('新文件名')
    expect(redone.doc.nodes).toEqual({})
  })

  it('撤销不能把同伴改好的同一字段写回旧值', () => {
    const { doc, node, edited } = setupPeerHistory()
    const peerNode = { ...edited.doc.nodes[node.id], text: '同伴文字' }
    const remote = { ...edited.doc, nodes: { [node.id]: peerNode } }
    const undone = undoCommand(remote, edited.history)
    expect(undone.doc.title).toBe(doc.title)
    expect(undone.doc.nodes[node.id].text).toBe('同伴文字')
  })

  it('其他字段由同伴编辑，不阻止撤销/重做自己的位移', () => {
    const { node, edited } = setupPeerHistory()
    const moved = executeCommand(edited.doc, edited.history, moveNodesBy([node.id], 8, 0), 3000)
    const remote = {
      ...moved.doc,
      nodes: { [node.id]: { ...moved.doc.nodes[node.id], text: '同伴文字' } },
    }
    const undone = undoCommand(remote, moved.history)
    expect(undone.doc.nodes[node.id].position.x).toBe(0)
    const redone = redoCommand(undone.doc, undone.history)
    expect(redone.doc.nodes[node.id].position.x).toBe(8)
    expect(redone.doc.nodes[node.id].text).toBe('同伴文字')
  })

  it('撤销之后同伴修改同一字段，重做不能覆写', () => {
    const { node, edited } = setupPeerHistory()
    const undone = undoCommand(edited.doc, edited.history)
    const remote = {
      ...undone.doc,
      nodes: { [node.id]: { ...undone.doc.nodes[node.id], text: '同伴文字' } },
    }
    const redone = redoCommand(remote, undone.history)
    expect(redone.doc).toBe(remote)
    expect(redone.history.future).toEqual([])
  })

  it('相同位置、大小、叠放顺序不写入历史，也不清掉重做', () => {
    const { node, edited } = setupPeerHistory()
    const undone = undoCommand(edited.doc, edited.history)
    for (const command of [
      bringToFront([node.id]),
      sendToBack([node.id]),
      setNodePositions({ [node.id]: node.position }),
      resizeNode(node.id, node.position, node.size),
    ]) {
      const result = executeCommand(undone.doc, undone.history, command, 10000)
      expect(result.doc).toBe(undone.doc)
      expect(result.history).toBe(undone.history)
    }
  })
})
