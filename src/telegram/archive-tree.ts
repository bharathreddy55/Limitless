import type { ArchivedChat } from './saved-client'
import { telegramAlbumPath } from './album-title'

export type ArchiveBranch = {
  folders: Map<string, ArchiveBranch>
  chats: { name: string; chat: ArchivedChat }[]
}

export function archiveTree(chats: ArchivedChat[], linked: Set<number>) {
  const branch = (): ArchiveBranch => ({ folders: new Map(), chats: [] })
  const root = branch()
  const albumChats: { parent: ArchiveBranch; name: string; chat: ArchivedChat }[] = []
  for (const chat of chats) {
    if (linked.has(chat.chatId)) continue
    const parts = telegramAlbumPath(chat.title)
    const name = parts.pop()!
    let parent = root
    for (const part of parts) {
      if (!parent.folders.has(part)) parent.folders.set(part, branch())
      parent = parent.folders.get(part)!
    }
    if (chat.title.toLowerCase().endsWith('::tgstorage')) albumChats.push({ parent, name, chat })
    else parent.chats.push({ name, chat })
  }
  for (const { parent, name, chat } of albumChats) {
    const folder = parent.folders.get(name)
    if (folder) folder.chats.push({ name: 'Photos and files', chat })
    else parent.chats.push({ name, chat })
  }
  return root
}
