// 协作状态：一个会话只绑定当前编辑器中的一份文档。
import { create } from 'zustand'
import type { CollabAdapter, CollabPeer } from '@/core/collab/adapter'
import { createId } from '@/core/model/factories'
import { setLastOpened } from '@/core/io/persist'
import { setCollabBroadcast, useDocumentStore } from './documentStore'

export type CollabStatus = 'off' | 'connecting' | 'connected' | 'offline'

export interface CollabStore {
  status: CollabStatus
  room: string | null
  peers: CollabPeer[]
  /** 加入房间；不传 room 则新建一个 */
  join: (room?: string) => string
  leave: () => void
  share: () => string
  initFromUrl: () => void
  pushCursor: (pos: { x: number; y: number } | null) => void
}

interface Session {
  id: string
  docId: string
  /** 通过链接进入编辑器时允许采用房间中已经存在的文档一次。 */
  awaitingInitialDoc: boolean
}

let active: Session | null = null
let adapter: CollabAdapter | null = null
let loading: Promise<CollabAdapter> | null = null

/** yjs 只有开启协作时才用到：不进首屏 */
const loadAdapter = () =>
  (loading ??= import('@/core/collab/yjs')
    .then((m) => (adapter = m.createCollabAdapter()))
    .catch((err: unknown) => {
      loading = null
      throw err
    }))

function isCurrent(s: Session): boolean {
  return active === s && useDocumentStore.getState().doc.id === s.docId
}

function haltSession(): void {
  const wasActive = active !== null
  // 必须先让旧回调与旧广播都失效；销毁连接本身也可能同步触发回调。
  active = null
  setCollabBroadcast(null)
  if (wasActive) adapter?.leave()
}

function clearRoomFromUrl(): void {
  const url = new URL(window.location.href)
  if (!url.searchParams.has('room')) return
  url.searchParams.delete('room')
  window.history.replaceState(window.history.state, '', url.toString())
}

type SetState = (partial: Partial<CollabStore>) => void

function connect(a: CollabAdapter, session: Session, set: SetState): void {
  a.join({
    room: session.id,
    doc: useDocumentStore.getState().doc,
    callbacks: {
      onRemoteDoc: (doc) => {
        if (!isCurrent(session)) return
        const adopts = doc.id !== session.docId
        if (adopts && !session.awaitingInitialDoc) return
        session.awaitingInitialDoc = false
        session.docId = doc.id
        useDocumentStore.getState().setDoc(doc, { resetHistory: adopts, remote: true })
        if (adopts) setLastOpened(doc.id)
      },
      onPeers: (peers) => {
        if (isCurrent(session)) set({ peers })
      },
      onStatus: (status) => {
        if (!isCurrent(session)) return
        if (status === 'connected') session.awaitingInitialDoc = false
        set({ status })
      },
    },
  })
  if (isCurrent(session)) {
    setCollabBroadcast((doc) => {
      if (active === session && doc.id === session.docId) a.pushLocal(doc)
    })
  }
}

export const useCollabStore = create<CollabStore>()((set, get) => ({
  status: 'off',
  room: null,
  peers: [],

  join: (room) => {
    const current = useDocumentStore.getState().doc
    const id = room || `r-${createId().slice(0, 10)}`
    if (active?.id === id && active.docId === current.id) return id
    haltSession()
    const session = { id, docId: current.id, awaitingInitialDoc: Boolean(room) }
    active = session
    set({ room: id, status: 'connecting', peers: [] })
    void loadAdapter()
      .then((a) => {
        if (isCurrent(session)) connect(a, session, set)
      })
      .catch(() => {
        if (!isCurrent(session)) return
        haltSession()
        set({ status: 'offline' })
      })
    return id
  },

  leave: () => {
    haltSession()
    clearRoomFromUrl()
    set({ status: 'off', room: null, peers: [] })
  },

  share: () => {
    const room = get().room ?? get().join()
    const url = new URL(window.location.href)
    url.searchParams.set('room', room)
    return url.toString()
  },

  initFromUrl: () => {
    const room = new URLSearchParams(window.location.search).get('room')
    if (room) get().join(room)
  },

  pushCursor: (pos) => {
    if (active && isCurrent(active)) adapter?.pushCursor(pos)
  },
}))
