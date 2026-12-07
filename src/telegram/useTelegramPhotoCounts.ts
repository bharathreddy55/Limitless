import { useEffect, useRef, useState, type RefObject } from 'react'
import type { TelegramChatAddress, TelegramSubgroup } from '../storage'
import type { PhotoCount } from './album-photo-counts'
import type { ArchivedChat, SavedSession } from './saved-client'

export function useTelegramPhotoCounts(
  session: RefObject<SavedSession | null>,
  connected: boolean,
  archivedChats: ArchivedChat[],
  groups: TelegramSubgroup[],
) {
  const [photoCounts, setPhotoCounts] = useState(new Map<number, PhotoCount | null>())
  const counted = useRef(new Set<number>())
  const activeRequest = useRef<AbortController | null>(null)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    const client = session.current
    if (!connected || !client) return
    const request = new AbortController()
    activeRequest.current = request
    const sources = new Map<number, TelegramChatAddress | ArchivedChat>()
    for (const chat of archivedChats) sources.set(chat.chatId, chat)
    for (const group of groups) {
      if (group.state === 'archived') sources.set(group.peer.chatId, group.peer)
    }
    const queue = [...sources.values()].filter(source => !counted.current.has(source.chatId)).values()
    const countAvailablePhotos = async () => {
      for (const source of queue) {
        if (request.signal.aborted) return
        const count = await client.countPhotos(source, request.signal).catch(() => null)
        if (request.signal.aborted) return
        if (count) counted.current.add(source.chatId)
        setPhotoCounts(current => new Map(current).set(source.chatId, count))
      }
    }
    void countAvailablePhotos()
    void countAvailablePhotos()
    return () => {
      request.abort()
      if (activeRequest.current === request) activeRequest.current = null
    }
  }, [session, connected, archivedChats, groups, revision])

  function refreshPhotoCounts(chatIds?: ReadonlySet<number>) {
    activeRequest.current?.abort()
    if (chatIds) {
      for (const id of chatIds) counted.current.delete(id)
      setPhotoCounts(current => new Map([...current].filter(([id]) => !chatIds.has(id))))
    } else {
      counted.current.clear()
      setPhotoCounts(new Map())
    }
    setRevision(value => value + 1)
  }

  return { photoCounts, refreshPhotoCounts }
}
