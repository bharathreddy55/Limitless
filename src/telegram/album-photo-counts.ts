import { albumChatCoverKey, albumPathCoverKey, type TelegramSubgroup } from '../storage'
import { albumLabel, telegramAlbumPath } from './album-title'
import type { ArchivedChat } from './saved-client'

export type PhotoCount = { count: number; approximate: boolean }

export function albumPhotoSources(archived: ArchivedChat[], groups: TelegramSubgroup[], paths: Map<string, string[]>) {
  const byAlbum = new Map<string, Set<number>>()
  function include(key: string, id: number) {
    const ids = byAlbum.get(key) ?? new Set<number>()
    ids.add(id)
    byAlbum.set(key, ids)
  }
  function includePath(path: string[], id: number) {
    include(albumChatCoverKey(id), id)
    for (let depth = 0; depth <= path.length; depth++) {
      include(albumPathCoverKey(path.slice(0, depth)), id)
    }
  }
  const linked = new Set<number>()
  for (const group of groups) {
    if ('peer' in group) linked.add(group.peer.chatId)
    if (group.state !== 'archived') continue
    const path = paths.get(group.albumId)
    if (path) includePath(path.map(albumLabel), group.peer.chatId)
  }
  for (const chat of archived) {
    if (!linked.has(chat.chatId)) includePath(telegramAlbumPath(chat.title), chat.chatId)
  }
  return byAlbum
}

export function sumAlbumPhotos(ids: ReadonlySet<number> | undefined, counts: ReadonlyMap<number, PhotoCount | null>) {
  let count = 0
  let approximate = false
  for (const id of ids ?? []) {
    const photos = counts.get(id)
    if (!photos) return undefined
    count += photos.count
    approximate ||= photos.approximate
  }
  return { count, approximate }
}

export function formatAlbumPhotos(photos: PhotoCount) {
  return `${photos.approximate ? 'About ' : ''}${photos.count.toLocaleString()} ${photos.count === 1 ? 'photo' : 'photos'}`
}
