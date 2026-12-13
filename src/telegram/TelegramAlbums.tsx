import { Bookmark, ChevronRight, FolderOpen, LockKeyhole, MessagesSquare, Search, Send, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { folderSegments, type Folder } from '../library'
import { albumChatCoverKey, albumPathCoverKey, type TelegramSubgroup } from '../storage'
import { archiveTree, type ArchiveBranch } from './archive-tree'
import { albumLabel } from './album-title'
import { albumPhotoSources, formatAlbumPhotos, sumAlbumPhotos, type PhotoCount } from './album-photo-counts'
import type { ArchivedChat } from './saved-client'

export function TelegramAlbums({ album, folders, albumIds, groups, covers, photoCounts, archived, archiveStatus, archivePath, childSearch, onFolder, onArchive, onFindArchive, showingPhotos, busy, locked, onAlbum, onChat }: {
  archivePath: string[]
  childSearch: string
  onFolder: (name: string) => void
  archived: ArchivedChat[]
  archiveStatus: string
  onArchive: (chat: ArchivedChat) => void
  onFindArchive: (albumId: string | null, path: string[], chat?: ArchivedChat) => void
  album?: Folder
  folders: Folder[]
  albumIds: string[]
  groups: TelegramSubgroup[]
  covers: ReadonlyMap<string, string>
  photoCounts: ReadonlyMap<number, PhotoCount | null>
  showingPhotos: boolean
  busy: boolean
  locked: (key: string) => boolean
  onAlbum: (id: string) => void
  onChat: (id: string) => void
}) {
  const [search, setSearch] = useState('')
  const [origin, setOrigin] = useState('All')
  const [showArchiveNotice, setShowArchiveNotice] = useState(true)
  const foldersById = new Map(folders.map((folder) => [folder.id, folder]))
  const visibleFolders = new Set<string>()
  const childCounts = new Map<string, number>()
  const childNames = new Map<string, Set<string>>()
  const photoAlbums = new Set(groups.filter((group) => group.purpose === 'album-photos' && group.state === 'archived').map((group) => group.albumId))
  const subgroupCounts = new Map<string, number>()
  for (const group of groups) {
    if (group.purpose !== 'album-photos') subgroupCounts.set(group.albumId, (subgroupCounts.get(group.albumId) ?? 0) + 1)
  }
  for (const id of [...albumIds, ...groups.map((group) => group.albumId)]) {
    let folder = foldersById.get(id)
    while (folder && !visibleFolders.has(folder.id)) {
      visibleFolders.add(folder.id)
      if (folder.parentId) {
        childCounts.set(folder.parentId, (childCounts.get(folder.parentId) ?? 0) + 1)
        const names = childNames.get(folder.parentId) ?? new Set<string>()
        names.add(albumLabel(folder.name))
        childNames.set(folder.parentId, names)
      }
      folder = foldersById.get(folder.parentId ?? '')
    }
  }

  const children = archivePath.length ? [] : folders
    .filter((folder) => visibleFolders.has(folder.id) && (folder.parentId ?? null) === (album?.id ?? null))
    .sort((left, right) => left.name.localeCompare(right.name))
  const subgroups = album && !archivePath.length ? groups.filter((group) => group.albumId === album.id && group.purpose !== 'album-photos')
    .sort((left, right) => left.name.localeCompare(right.name)) : []
  const paths = useMemo(() => folderSegments(folders), [folders])
  const photoSources = useMemo(() => albumPhotoSources(archived, groups, paths), [archived, groups, paths])
  const localPaths = new Map([...paths].filter(([id]) => visibleFolders.has(id)))
  const root = archiveTree(archived, new Set(groups.flatMap(group => 'peer' in group ? [group.peer.chatId] : [])), [...localPaths.values()].map(path => path.map(albumLabel)))
  const path: string[] = []
  let ancestor = album
  const visited = new Set<string>()
  while (ancestor && !visited.has(ancestor.id)) {
    visited.add(ancestor.id)
    path.unshift(albumLabel(ancestor.name))
    ancestor = foldersById.get(ancestor.parentId ?? '')
  }
  const branch = [...path, ...archivePath].reduce<typeof root | undefined>((node, name) => node?.folders.get(name), root)
  const currentPath = [...path, ...archivePath]
  const nested = Boolean(album || archivePath.length)
  const query = search.trim().toLocaleLowerCase()
  const finding = !nested && Boolean(query)
  const cards = children.map(folder => {
    const count = subgroupCounts.get(folder.id) ?? 0
    const knownChildren = childNames.get(folder.id)
    const remote = branch?.folders.get(albumLabel(folder.name))
    const childCount = (childCounts.get(folder.id) ?? 0) + [...remote?.folders.keys() ?? []].filter(name => !knownChildren?.has(name)).length + (remote?.chats.length ?? 0)
    const description = [
      childCount && `${childCount} child ${childCount === 1 ? 'album' : 'albums'}`,
      count && `${count} ${count === 1 ? 'subgroup' : 'subgroups'}`,
      photoAlbums.has(folder.id) && 'Photo library',
    ].filter(Boolean).join(' · ') || 'Album'
    return { key: folder.id, createdHere: true, fromTelegram: Boolean(remote?.fromTelegram), coverKey: albumPathCoverKey([...currentPath, albumLabel(folder.name)]), name: folder.name, color: folder.color, description, open: () => onAlbum(folder.id) }
  })
  const localNames = new Set(children.map(folder => albumLabel(folder.name)))
  for (const [name, child] of branch?.folders ?? []) {
    if (localNames.has(name)) continue
    const count = child.folders.size + child.chats.length
    cards.push({ key: 'folder:' + name, createdHere: false, fromTelegram: true, coverKey: albumPathCoverKey([...currentPath, name]), name, color: 'blue', description: `${count} child ${count === 1 ? 'album' : 'albums'}`, open: () => onFolder(name) })
  }
  const counts = new Map<string, number>()
  for (const { name } of branch?.chats ?? []) counts.set(name, (counts.get(name) ?? 0) + 1)
  for (const { name, chat } of branch?.chats ?? []) {
    cards.push({ key: 'chat:' + chat.chatId, createdHere: false, fromTelegram: true, coverKey: albumChatCoverKey(chat.chatId), name, color: 'mint', description: counts.get(name)! > 1 || localNames.has(name) ? 'Chat ' + chat.chatId : 'Photo library', open: () => onArchive(chat) })
  }
  const albumCount = cards.length
  if (finding) {
    cards.length = 0
    const localByPath = new Map([...localPaths].map(([id, segments]) => [JSON.stringify(segments.map(albumLabel)), id]))
    const pending: { node: ArchiveBranch; path: string[]; anchor: string | null; relative: string[] }[] =
      [{ node: root, path: [], anchor: null, relative: [] }]
    while (pending.length) {
      const { node, path, anchor, relative } = pending.pop()!
      for (const [name, child] of node.folders) {
        const fullPath = [...path, name]
        const local = localByPath.get(JSON.stringify(fullPath))
        const childPath = [...relative, name]
        pending.push({ node: child, path: fullPath, anchor: local ?? anchor, relative: local ? [] : childPath })
        if (fullPath.join(' / ').toLocaleLowerCase().includes(query)) {
          cards.push({ key: 'match:' + JSON.stringify(fullPath), createdHere: Boolean(local), fromTelegram: child.fromTelegram, coverKey: albumPathCoverKey(fullPath), name, color: 'blue', description: path.join(' / ') || 'Top-level album',
            open: () => local ? onAlbum(local) : onFindArchive(anchor, childPath) })
        }
      }
      for (const { name, chat } of node.chats) {
        if ([...path, name].join(' / ').toLocaleLowerCase().includes(query)) {
          cards.push({ key: 'chat:' + chat.chatId, createdHere: false, fromTelegram: true, coverKey: albumChatCoverKey(chat.chatId), name, color: 'mint', description: path.join(' / ') || 'Top-level album',
            open: () => onFindArchive(anchor, relative, chat) })
        }
      }
    }
    for (const group of groups) {
      if (group.purpose === 'album-photos' || group.state !== 'archived') continue
      const path = localPaths.get(group.albumId) ?? []
      if ([...path, group.name].join(' / ').toLocaleLowerCase().includes(query)) {
        cards.push({ key: 'group:' + group.id, createdHere: true, fromTelegram: false, coverKey: albumChatCoverKey(group.peer.chatId), name: group.name, color: 'mint', description: path.join(' / '), open: () => onChat(group.id) })
      }
    }
  }
  cards.sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key))

  const fromTelegram = cards.filter(card => card.fromTelegram).length
  const filtered = nested ? cards.filter(card => card.name.toLocaleLowerCase().includes(childSearch))
    : origin === 'All' ? cards : cards.filter(card => origin === 'Created here' ? card.createdHere : card.fromTelegram)
  const visibleSubgroups = subgroups.filter(group => group.name.toLocaleLowerCase().includes(childSearch))
  const origins = ['All', 'Created here', 'From Telegram']
  const visibleSources = photoSources.get(albumPathCoverKey(currentPath))
  const libraryPhotos = !archiveStatus ? sumAlbumPhotos(visibleSources, photoCounts) : undefined
  const unavailable = visibleSources && [...visibleSources].some(id => photoCounts.get(id) === null)
  const photoSummary = libraryPhotos ? formatAlbumPhotos(libraryPhotos)
    : unavailable ? 'Some photo counts unavailable' : archiveStatus ? undefined : 'Counting photos…'

  return <div className={nested ? 'telegram-albums' : 'telegram-albums telegram-albums-home'}>
    <p className="telegram-photo-summary" data-testid="album-photo-summary">
      {albumCount.toLocaleString()} {albumCount === 1 ? 'album' : 'albums'}{photoSummary && ` · ${photoSummary}`}
    </p>
    {!nested && !finding && <div className="telegram-album-summary">
      <button className="telegram-chat-card saved-messages-card" type="button" disabled={busy} onClick={() => onChat('')}>
        <span className="saved-transfer-icon"><Bookmark size={19} aria-hidden="true" /></span>
        <span><strong>Saved Messages</strong><small>Your personal Telegram chat</small></span>
        <ChevronRight size={17} aria-hidden="true" />
      </button>
      {showArchiveNotice && fromTelegram > 0 && <div className="telegram-archive-notice">
        <Send size={17} aria-hidden="true" />
        <p>{fromTelegram} {fromTelegram === 1 ? 'album from' : 'albums from'} Archived Chats</p>
        <button className="icon-button" type="button" aria-label="Dismiss archive notice" onClick={() => setShowArchiveNotice(false)}><X size={17} aria-hidden="true" /></button>
      </div>}
    </div>}
    {!nested && <div className="telegram-album-toolbar">
      <div className="search telegram-album-search">
        <Search size={18} aria-hidden="true" />
        <input type="search" aria-label="Find albums" placeholder="Find albums" value={search}
          onChange={event => setSearch(event.target.value)} />
        {search && <button className="icon-button" type="button" aria-label="Clear album search" onClick={() => setSearch('')}>
          <X size={16} aria-hidden="true" />
        </button>}
      </div>
      <div className="telegram-album-origins" role="group" aria-label="Album origin">
        {origins.map(option => <button key={option} type="button" aria-pressed={origin === option} onClick={() => setOrigin(option)}>{option}</button>)}
      </div>
    </div>}
    {filtered.length > 0 && <section aria-label={nested ? 'Child albums' : 'Albums'}>
      {nested && <h2>Child albums</h2>}
      <div className="telegram-album-grid">
        {filtered.map(card => {
          const isLocked = locked(card.coverKey)
          const cover = isLocked ? undefined : covers.get(card.coverKey)
          const photos = !archiveStatus && !isLocked ? sumAlbumPhotos(photoSources.get(card.coverKey), photoCounts) : undefined
          return <button key={card.key} type="button" className="telegram-album-card" aria-label={card.name}
            aria-describedby={`album-description-${encodeURIComponent(card.key)}`} disabled={busy} onClick={() => { setSearch(''); card.open() }}>
            <span className={`telegram-album-cover ${card.color}`}>{isLocked ? <LockKeyhole size={25} aria-hidden="true" /> : cover
              ? <img className="album-cover-image" src={cover} alt="" loading="lazy" />
              : <FolderOpen size={28} aria-hidden="true" />}</span>
            <span className="telegram-album-label"><span><strong>{card.name}</strong><small id={`album-description-${encodeURIComponent(card.key)}`}>{isLocked ? 'Locked' : card.description}{photos && ` · ${formatAlbumPhotos(photos)}`}{card.fromTelegram && <Send className="telegram-card-origin" size={13} role="img" aria-label="From Telegram" />}</small></span>
              <ChevronRight size={19} aria-hidden="true" /></span>
          </button>
        })}
      </div>
    </section>}
    {archiveStatus && <p role="status">{archiveStatus}</p>}
    {!archiveStatus && (finding || (nested && childSearch && !showingPhotos) || (!nested && origin !== 'All'))
      && filtered.length === 0 && visibleSubgroups.length === 0 && <p role="status">No matching albums.</p>}
    {!archiveStatus && !finding && !childSearch && (nested || origin === 'All') && !showingPhotos && cards.length === 0 && subgroups.length === 0 && <div className="empty telegram-album-empty">
      <span className="empty-icon"><FolderOpen size={23} aria-hidden="true" /></span>
      <h2>{nested ? 'This album is empty' : 'No Telegram albums yet'}</h2>
      <p>{archivePath.length ? 'Refresh to check for album changes.' : album ? 'Choose Add photos or videos to upload to this album.' : 'Choose New album to get started.'}</p>
    </div>}

    {album && visibleSubgroups.length > 0 && <section aria-labelledby="telegram-subgroups-heading">
      <h2 id="telegram-subgroups-heading">Subgroups</h2>
      <div className="telegram-subgroup-grid">
        {visibleSubgroups.map((group) => {
          const key = group.state === 'archived' ? albumChatCoverKey(group.peer.chatId) : undefined
          const isLocked = Boolean(key && locked(key))
          const cover = key && !isLocked ? covers.get(key) : undefined
          const photos = group.state === 'archived' && !isLocked ? photoCounts.get(group.peer.chatId) : undefined
          return <button className="telegram-chat-card" key={group.id} type="button"
            disabled={busy || group.state !== 'archived'} onClick={() => onChat(group.id)}>
            <span className="saved-transfer-icon">{isLocked ? <LockKeyhole size={20} aria-hidden="true" /> : cover
              ? <img className="album-cover-image" src={cover} alt="" loading="lazy" />
              : <MessagesSquare size={20} aria-hidden="true" />}</span>
            <span><strong>{group.name}</strong><small>{isLocked ? 'Locked' : group.state === 'archived' ? 'Private Telegram chat' : 'Setup pending'}{photos && ` · ${formatAlbumPhotos(photos)}`}</small></span>
            {group.state === 'archived' && <ChevronRight size={19} aria-hidden="true" />}
          </button>
        })}
      </div>
    </section>}

  </div>
}
