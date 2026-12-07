import { folderSegments, type Folder } from '../library'
import type { TelegramChatAddress, TelegramSubgroup } from '../storage'
import { albumLabel, telegramAlbumPath } from './album-title'
import type { ArchivedChat } from './saved-client'

export type AlbumDestination = {
  id: string
  label: string
  path: string[]
  folderId?: string
  peer?: TelegramChatAddress | ArchivedChat
}

export function isAlbumPath(parent: string[], child: string[]) {
  return parent.every((part, index) => part === child[index])
}

export function albumDestinations(folders: Folder[], groups: TelegramSubgroup[], chats: ArchivedChat[]) {
  const paths = folderSegments(folders)
  const localPaths = new Set<string>()
  const destinations = new Map<string, AlbumDestination>()
  for (const folder of folders) {
    const path = paths.get(folder.id)!.map(albumLabel)
    localPaths.add(JSON.stringify(path))
    destinations.set(folder.id, { id: folder.id, label: path.join(' / '), path, folderId: folder.id })
  }
  const linked = new Set<number>()
  for (const group of groups) {
    if (group.state !== 'archived') continue
    linked.add(group.peer.chatId)
    const folder = destinations.get(group.albumId)
    if (!folder) continue
    if (group.purpose === 'album-photos') folder.peer = group.peer
    else {
      const path = [...folder.path, group.name]
      destinations.set(group.id, { id: group.id, label: path.join(' / '), path, folderId: folder.id, peer: group.peer })
    }
  }
  for (const chat of chats) {
    if (linked.has(chat.chatId)) continue
    const path = telegramAlbumPath(chat.title)
    for (let depth = 1; depth < path.length; depth++) {
      const branch = path.slice(0, depth)
      const key = JSON.stringify(branch)
      const id = 'path:' + key
      if (!localPaths.has(key) && !destinations.has(id)) destinations.set(id, { id, label: branch.join(' / '), path: branch })
    }
    const id = 'chat:' + chat.chatId
    const label = localPaths.has(JSON.stringify(path)) ? [...path, 'Photos and files'].join(' / ') : path.join(' / ')
    destinations.set(id, { id, label, path, peer: chat })
  }
  const labels = new Map<string, number>()
  for (const { label } of destinations.values()) labels.set(label, (labels.get(label) ?? 0) + 1)
  return [...destinations.values()].map(item => (labels.get(item.label) ?? 0) > 1 && item.peer
    ? { ...item, label: `${item.label} · Chat ${item.peer.chatId}` } : item)
    .sort((a, b) => a.label.localeCompare(b.label))
}
