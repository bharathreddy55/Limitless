import type { ArchivedChat } from './saved-client'

export type ArchiveBranch = {
  folders: Map<string, ArchiveBranch>
  chats: { name: string; chat: ArchivedChat }[]
}

export function archiveTree(chats: ArchivedChat[], linked: Set<number>) {
  const branch = (): ArchiveBranch => ({ folders: new Map(), chats: [] })
  const root = branch()
  for (const chat of chats) {
    if (linked.has(chat.chatId)) continue
    const divider = chat.title.lastIndexOf(' · ')
    const parts = divider >= 0 ? chat.title.slice(0, divider).split(' / ') : []
    const name = divider >= 0 ? chat.title.slice(divider + 3) : chat.title
    let parent = root
    for (const part of parts) {
      if (!parent.folders.has(part)) parent.folders.set(part, branch())
      parent = parent.folders.get(part)!
    }
    parent.chats.push({ name, chat })
  }
  return root
}
