import { Bookmark, ChevronRight, FolderOpen, MessagesSquare } from 'lucide-react'
import type { Folder } from '../library'
import type { TelegramSubgroup } from '../storage'
import { archiveTree } from './archive-tree'
import { albumLabel } from './album-title'
import { ArchiveAlbums } from './ArchiveAlbums'
import type { ArchivedChat } from './saved-client'

export function TelegramAlbums({ album, folders, albumIds, groups, archived, archiveStatus, onArchive, showingPhotos, busy, onAlbum, onChat }: {
  archived: ArchivedChat[]
  archiveStatus: string
  onArchive: (chat: ArchivedChat) => void
  album?: Folder
  folders: Folder[]
  albumIds: string[]
  groups: TelegramSubgroup[]
  showingPhotos: boolean
  busy: boolean
  onAlbum: (id: string) => void
  onChat: (id: string) => void
}) {
  const foldersById = new Map(folders.map((folder) => [folder.id, folder]))
  const visibleFolders = new Set<string>()
  const childCounts = new Map<string, number>()
  const photoAlbums = new Set(groups.filter((group) => group.purpose === 'album-photos' && group.state === 'archived').map((group) => group.albumId))
  const subgroupCounts = new Map<string, number>()
  for (const group of groups) {
    if (group.purpose !== 'album-photos') subgroupCounts.set(group.albumId, (subgroupCounts.get(group.albumId) ?? 0) + 1)
  }
  for (const id of [...albumIds, ...groups.map((group) => group.albumId)]) {
    let folder = foldersById.get(id)
    while (folder && !visibleFolders.has(folder.id)) {
      visibleFolders.add(folder.id)
      if (folder.parentId) childCounts.set(folder.parentId, (childCounts.get(folder.parentId) ?? 0) + 1)
      folder = foldersById.get(folder.parentId ?? '')
    }
  }

  const children = folders
    .filter((folder) => visibleFolders.has(folder.id) && (folder.parentId ?? null) === (album?.id ?? null))
    .sort((left, right) => left.name.localeCompare(right.name))
  const subgroups = album ? groups.filter((group) => group.albumId === album.id && group.purpose !== 'album-photos')
    .sort((left, right) => left.name.localeCompare(right.name)) : []
  const root = archiveTree(archived, new Set(groups.flatMap(group => 'peer' in group ? [group.peer.chatId] : [])))
  const path: string[] = []
  let ancestor = album
  const visited = new Set<string>()
  while (ancestor && !visited.has(ancestor.id)) {
    visited.add(ancestor.id)
    path.unshift(albumLabel(ancestor.name))
    ancestor = foldersById.get(ancestor.parentId ?? '')
  }
  const branch = path.reduce<typeof root | undefined>((node, name) => node?.folders.get(name), root)
  if (branch) for (const child of children) branch.folders.delete(albumLabel(child.name))
  const hasArchive = branch && (branch.folders.size > 0 || branch.chats.length > 0)

  return <div className="telegram-albums">
    {children.length > 0 && <section aria-label={album ? 'Child albums' : 'Albums'}>
      {album && <h2>Child albums</h2>}
      <div className="telegram-album-grid">
        {children.map((folder) => {
          const count = subgroupCounts.get(folder.id) ?? 0
          const childCount = childCounts.get(folder.id) ?? 0
          const contents = [
            childCount && `${childCount} child ${childCount === 1 ? 'album' : 'albums'}`,
            count && `${count} ${count === 1 ? 'subgroup' : 'subgroups'}`,
            photoAlbums.has(folder.id) && 'Photo library',
          ].filter(Boolean).join(' · ') || 'Album'
          return <button className="telegram-album-card" key={folder.id} type="button" aria-label={folder.name}
            aria-describedby={`album-description-${folder.id}`}
            disabled={busy} onClick={() => onAlbum(folder.id)}>
            <span className={`telegram-album-cover ${folder.color}`}><FolderOpen size={28} aria-hidden="true" /></span>
            <span className="telegram-album-label">
              <span><strong>{folder.name}</strong><small id={`album-description-${folder.id}`}>{contents}</small></span>
              <ChevronRight size={19} aria-hidden="true" />
            </span>
          </button>
        })}
      </div>
    </section>}

    {hasArchive && <section aria-label="Archived Telegram albums"><h2>From Archived Chats</h2>
      <ArchiveAlbums branch={branch} onOpen={onArchive} busy={busy} /></section>}
    {archiveStatus && <p role="status">{archiveStatus}</p>}
    {!archiveStatus && !hasArchive && !showingPhotos && children.length === 0 && subgroups.length === 0 && <div className="empty telegram-album-empty">
      <span className="empty-icon"><FolderOpen size={23} aria-hidden="true" /></span>
      <h2>{album ? 'This album is empty' : 'No Telegram albums yet'}</h2>
      <p>{album ? 'Choose Add photos to put the first photos here.' : 'Choose New album to get started.'}</p>
    </div>}

    {album && subgroups.length > 0 && <section aria-labelledby="telegram-subgroups-heading">
      <h2 id="telegram-subgroups-heading">Subgroups</h2>
      <div className="telegram-subgroup-grid">
        {subgroups.map((group) => <button className="telegram-chat-card" key={group.id} type="button"
          disabled={busy || group.state !== 'archived'} onClick={() => onChat(group.id)}>
          <span className="saved-transfer-icon"><MessagesSquare size={20} aria-hidden="true" /></span>
          <span><strong>{group.name}</strong><small>{group.state === 'archived' ? 'Private Telegram chat' : 'Setup pending'}</small></span>
          {group.state === 'archived' && <ChevronRight size={19} aria-hidden="true" />}
        </button>)}
      </div>
    </section>}

    {!album && <button className="telegram-chat-card saved-messages-card" type="button" disabled={busy} onClick={() => onChat('')}>
      <span className="saved-transfer-icon"><Bookmark size={21} aria-hidden="true" /></span>
      <span><strong>Saved Messages</strong><small>Your personal Telegram chat</small></span>
      <ChevronRight size={19} aria-hidden="true" />
    </button>}
  </div>
}
