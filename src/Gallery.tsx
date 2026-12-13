import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown, Film, Folder, Heart, ImageOff, LockKeyhole } from 'lucide-react'
import { FileBadge, PhotoThumbnail, useObjectUrl } from './components'
import { displaySize, fileKind, folderPaths, formatDate, type DisplayFile, type Folder as LibraryFolder, type LibraryFile } from './library'

function dayStart(time: number) {
  const date = new Date(time)
  return date.setHours(0, 0, 0, 0)
}

const groupDate = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' })

const mediaLayouts = [
  { id: 'timeline', label: 'Timeline', pageSize: 0 },
  { id: 'single', label: 'Large preview', pageSize: 1 },
  { id: 'nine', label: '3 × 3 (9 at a time)', pageSize: 9 },
  { id: 'sixteen', label: '4 × 4 (16 at a time)', pageSize: 16 },
  { id: 'twenty-five', label: '5 × 5 (25 at a time)', pageSize: 25 },
  { id: 'thirty-six', label: '6 × 6 (36 at a time)', pageSize: 36 },
  { id: 'names', label: 'Names only', pageSize: 0 },
] as const

export function VideoHoverPreview({ content }: { content: Blob }) {
  const url = useObjectUrl(content)
  const player = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    const video = player.current
    return () => video?.pause()
  }, [url])
  return url && <video ref={player} className={`video-hover-preview${playing ? ' is-playing' : ''}`} src={url}
    muted autoPlay playsInline loop aria-hidden="true" tabIndex={-1}
    onPlaying={() => setPlaying(true)} onError={() => setPlaying(false)} />
}

export function MediaGallery<T extends DisplayFile>({ files, onOpen, onFavorite, renderThumbnail, renderVideoHover, renderToolbar, busy, flat = false, selection, albumLayouts = false, showEmptyLayout = false, viewKey, loadOlderMedia, loadOlderFiles }: {
  files: T[]
  onOpen: (file: T) => void
  onFavorite: (file: T) => void
  renderThumbnail?: (file: T) => ReactNode
  renderVideoHover?: (file: T) => ReactNode
  renderToolbar?: (layoutControl: ReactNode) => ReactNode
  busy: boolean
  flat?: boolean
  selection?: ReadonlySet<string>
  albumLayouts?: boolean
  showEmptyLayout?: boolean
  viewKey?: string
  loadOlderMedia?: (through: number) => Promise<number>
  loadOlderFiles?: () => void
}) {
  const [layout, setLayout] = useState<(typeof mediaLayouts)[number]>(mediaLayouts[0])
  const [hoveredVideo, setHoveredVideo] = useState<string>()
  const [previewVideo, setPreviewVideo] = useState<string>()
  const [layoutOpen, setLayoutOpen] = useState(false)
  const layoutControl = useRef<HTMLDivElement>(null)
  const layoutButton = useRef<HTMLButtonElement>(null)
  const layoutId = useId()
  const [revealed, setRevealed] = useState<{ viewKey?: string; count: number }>()
  const alternateLayout = albumLayouts && layout.id !== 'timeline'
  const inBatches = alternateLayout && layout.pageSize > 0
  const limit = revealed && revealed.viewKey === viewKey ? revealed.count : layout.pageSize
  const shownMedia = inBatches ? files.slice(0, limit) : files
  const canLoadMore = inBatches ? files.length > shownMedia.length || Boolean(loadOlderMedia) : Boolean(loadOlderFiles)

  useEffect(() => {
    setHoveredVideo(undefined)
    setPreviewVideo(undefined)
  }, [viewKey, layout, selection])

  useEffect(() => {
    if (!hoveredVideo || busy) return
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const stop = () => { setHoveredVideo(undefined); setPreviewVideo(undefined) }
    const timer = window.setTimeout(() => {
      if (!motion.matches && !document.hidden) setPreviewVideo(hoveredVideo)
    }, 160)
    window.addEventListener('blur', stop)
    document.addEventListener('visibilitychange', stop)
    motion.addEventListener('change', stop)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('blur', stop)
      document.removeEventListener('visibilitychange', stop)
      motion.removeEventListener('change', stop)
    }
  }, [hoveredVideo, busy])

  useEffect(() => {
    if (!layoutOpen) return
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !layoutControl.current?.contains(event.target)) setLayoutOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [layoutOpen])

  function closeLayout() {
    setLayoutOpen(false)
    layoutButton.current?.focus()
  }

  const groups = new Map<number, T[]>()
  for (const file of alternateLayout ? [] : files) {
    const key = flat ? 0 : dayStart(file.addedAt)
    const group = groups.get(key)
    if (group) group.push(file)
    else groups.set(key, [file])
  }
  const today = dayStart(Date.now())
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)

  async function showMore() {
    if (!inBatches) { loadOlderFiles?.(); return }
    const end = shownMedia.length + layout.pageSize
    const available = loadOlderMedia && files.length < end ? await loadOlderMedia(end) : files.length
    setRevealed({ viewKey, count: Math.min(end, Math.max(files.length, available)) })
  }

  function renderTile(file: T, namesOnly = false) {
    const video = fileKind(file) === 'video'
    const selected = selection?.has(file.id)
    const hoverable = video && !namesOnly && !selection && !busy
    const hovered = hoverable && hoveredVideo === file.id
    const stopPreview = () => { setHoveredVideo(undefined); setPreviewVideo(undefined) }
    return <article className={`media-tile${video ? ' video-tile' : ''}${hovered ? ' video-hovered' : ''}`} key={file.id}
      onPointerEnter={hoverable ? event => {
        if (event.pointerType === 'mouse' && !event.buttons && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
          setHoveredVideo(file.id)
        }
      } : undefined}
      onPointerLeave={hovered ? stopPreview : undefined}>
      <button className="media-open" onClick={() => { if (hovered) stopPreview(); onOpen(file) }} aria-label={`${selection ? 'Select' : 'Open'} ${file.name}`}
        aria-pressed={selected} disabled={Boolean(selection) && busy} title={file.name}>
        {!namesOnly && (renderThumbnail ? renderThumbnail(file) : video ? <Film size={32} aria-hidden="true" />
          : 'content' in file ? <PhotoThumbnail file={file} /> : <ImageOff size={24} aria-hidden="true" />)}
        {hovered && previewVideo === file.id && (renderVideoHover ? renderVideoHover(file)
          : 'content' in file && <VideoHoverPreview content={file.content} />)}
        <span className="tile-name">{file.name}</span>
        {selection && <span className="media-selection-mark" aria-hidden="true">
          {selected && <Check size={16} strokeWidth={3} />}
        </span>}
      </button>
      {!selection && <button className={`tile-favorite${file.favorite ? ' is-favorite' : ''}`}
        aria-label={`Favorite ${file.name}`} aria-pressed={file.favorite}
        disabled={busy} onClick={() => onFavorite(file)}>
        <Heart size={18} aria-hidden="true" />
      </button>}
    </article>
  }

  const layoutPicker = albumLayouts && (files.length > 0 || showEmptyLayout) && <div ref={layoutControl} className="album-photo-layout"
      onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setLayoutOpen(false) }}
      onKeyDown={event => {
        if (event.key === 'Escape' && layoutOpen) { event.stopPropagation(); closeLayout() }
      }}>
      <button ref={layoutButton} className="button" type="button" aria-expanded={layoutOpen} aria-controls={layoutId}
        onClick={() => setLayoutOpen(open => !open)}>
        Layout <span className="album-current-layout">{layout.label}</span><ChevronDown size={16} aria-hidden="true" />
      </button>
      <div id={layoutId} className="album-photo-options" role="group" aria-label="Media layout" hidden={!layoutOpen} inert={!layoutOpen}>
        {mediaLayouts.map(option => <button key={option.id} type="button" aria-pressed={layout.id === option.id} disabled={busy} onClick={() => {
          setLayout(option)
          setRevealed(undefined)
          closeLayout()
          if (option.pageSize >= 25 && files.length < option.pageSize) void loadOlderMedia?.(option.pageSize)
        }}>
          {option.label}{layout.id === option.id && <Check size={16} aria-hidden="true" />}
        </button>)}
      </div>
    </div>

  return <>
    {renderToolbar?.(layoutPicker)}
    {files.length > 0 && <div className="timeline">
    {!renderToolbar && layoutPicker}
    {alternateLayout && <section aria-label="Album media">
      <div className={`media-grid album-photo-grid album-photo-${layout.id}`}>
        {shownMedia.map(file => renderTile(file, layout.id === 'names'))}
      </div>
    </section>}
    {[...groups].map(([date, group]) => {
      const relative = date === today ? 'Today' : date === yesterday.getTime() ? 'Yesterday' : ''
      return <section className="day-group" key={date}>
        {!flat && <div className="day-heading">
          <h2>{relative || formatDate(date)}</h2>
          {relative && <span>{groupDate.format(date)}</span>}
        </div>}
        <div className="media-grid">
          {group.map(file => renderTile(file))}
        </div>
      </section>
    })}
    </div>}
    {canLoadMore && <div className="album-load-more">
      {inBatches && shownMedia.length > 0 && <span role="status">Showing {shownMedia.length} of {files.length} loaded items</span>}
      <button className="button" type="button" disabled={busy} onClick={() => void showMore()}>Load more</button>
    </div>}
  </>
}

export function AlbumGrid({ folders, files, locked, onOpen }: {
  folders: LibraryFolder[]
  files: LibraryFile[]
  locked: (id: string) => boolean
  onOpen: (folder: LibraryFolder) => void
}) {
  const covers = new Map<string, LibraryFile>()
  const counts = new Map<string, number>()
  for (const file of files) {
    if (!file.folderId) continue
    counts.set(file.folderId, (counts.get(file.folderId) ?? 0) + 1)
    const cover = covers.get(file.folderId)
    if (fileKind(file) === 'image' && (!cover || cover.addedAt < file.addedAt)) covers.set(file.folderId, file)
  }
  return <div className="album-grid">
    {folders.map((folder) => {
      const isLocked = locked(folder.id)
      const cover = isLocked ? undefined : covers.get(folder.id)
      const count = counts.get(folder.id) ?? 0
      return <button className="album" key={folder.id} onClick={() => onOpen(folder)}>
        <span className={`album-cover ${folder.color}`}>
          {isLocked ? <LockKeyhole size={30} aria-hidden="true" />
            : cover ? <PhotoThumbnail key={cover.id} file={cover} /> : <Folder size={36} aria-hidden="true" />}
        </span>
        <strong>{folder.name}</strong>
        <span>{isLocked ? 'Locked' : `${count} ${count === 1 ? 'item' : 'items'}`}</span>
      </button>
    })}
  </div>
}

export function FileList<T extends DisplayFile>({ files, folders, onOpen, onFavorite, busy, selection }: {
  files: T[]
  folders: LibraryFolder[]
  onOpen: (file: T) => void
  onFavorite: (file: T) => void
  busy: boolean
  selection?: ReadonlySet<string>
}) {
  const folderNames = folderPaths(folders)
  return <div className="file-list">
    <table>
      <thead><tr>
        <th scope="col">Name</th><th scope="col" className="col-folder">Album</th>
        <th scope="col" className="col-date">Date added</th><th scope="col" className="col-size">Size</th>
        <th scope="col" className="col-action"><span className="sr-only">Favorites</span></th>
      </tr></thead>
      <tbody>{files.map((file) => <tr key={file.id}>
        <td><button className="file-title" onClick={() => onOpen(file)} aria-label={selection ? `Select ${file.name}` : undefined}
          aria-pressed={selection?.has(file.id)} disabled={Boolean(selection) && busy}>
          {selection && <span aria-hidden="true">{selection.has(file.id) ? '✓' : '○'}</span>}
          <FileBadge file={file} />
          <span><strong>{file.name}</strong><small>{displaySize(file)}</small></span>
        </button></td>
        <td className="col-folder">{folderNames.get(file.folderId ?? '') ?? '—'}</td>
        <td className="col-date">{formatDate(file.addedAt)}</td>
        <td className="col-size">{displaySize(file)}</td>
        <td className="col-action">{!selection && <button className={file.favorite ? 'icon-button is-favorite' : 'icon-button'}
          aria-label={`Favorite ${file.name}`} aria-pressed={file.favorite} disabled={busy}
          onClick={() => onFavorite(file)}><Heart size={18} aria-hidden="true" /></button>}</td>
      </tr>)}</tbody>
    </table>
  </div>
}
