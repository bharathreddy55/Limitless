import type { ArchivedChat } from './saved-client'
import { telegramAlbumPath } from './album-title'

export type ArchiveBranch = {
  fromTelegram: boolean
  folders: Map<string, ArchiveBranch>
  chats: { name: string; chat: ArchivedChat }[]
}

export function archiveTree(chats: ArchivedChat[], linked: Set<number>, localPaths: string[][]) {
  const branch = (): ArchiveBranch => ({ fromTelegram: false, folders: new Map(), chats: [] })
  const root = branch()
  const albumChats: { parent: ArchiveBranch; name: string; chat: ArchivedChat }[] = []
  for (const path of localPaths) {
    let parent = root
    for (const name of path) {
      if (!parent.folders.has(name)) parent.folders.set(name, branch())
      parent = parent.folders.get(name)!
    }
  }
  for (const chat of chats) {
    if (linked.has(chat.chatId)) continue
    const parts = telegramAlbumPath(chat.title)
    const name = parts.pop()!
    let parent = root
    for (const part of parts) {
      if (!parent.folders.has(part)) parent.folders.set(part, branch())
      parent = parent.folders.get(part)!
      parent.fromTelegram = true
    }
    albumChats.push({ parent, name, chat })
  }
  for (const { parent, name, chat } of albumChats) {
    const folder = parent.folders.get(name)
    if (folder) {
      folder.fromTelegram = true
      folder.chats.push({ name: 'Photos and files', chat })
    }
    else parent.chats.push({ name, chat })
  }
  return root
}
