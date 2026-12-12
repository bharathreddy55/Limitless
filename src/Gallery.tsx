import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown, ChevronLeft, ChevronRight, Film, Folder, Heart, ImageOff } from 'lucide-react'
import { FileBadge, useObjectUrl } from './components'
import { canPreviewImage, displaySize, fileKind, folderPaths, formatDate, type DisplayFile, type Folder as LibraryFolder, type LibraryFile } from './library'

function PhotoThumbnail({ file }: { file: LibraryFile }) {
  const url = useObjectUrl(canPreviewImage(file) ? file.content : undefined)
  const [failed, setFailed] = useState(false)
  return url && !failed
    ? <img src={url} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
    : <ImageOff size={24} aria-hidden="true" />
}

function dayStart(time: number) {
  const date = new Date(time)
  return date.setHours(0, 0, 0, 0)
}

const groupDate = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' })

const photoLayouts = [
  { id: 'timeline', label: 'Timeline', pageSize: 0 },
  { id: 'single', label: 'Large photo', pageSize: 1 },
  { id: 'nine', label: '3 × 3 (9 per page)', pageSize: 9 },
  { id: 'sixteen', label: '4 × 4 (16 per page)', pageSize: 16 },
  { id: 'twenty-five', label: '5 × 5 (25 per page)', pageSize: 25 },
  { id: 'thirty-six', label: '6 × 6 (36 per page)', pageSize: 36 },
  { id: 'names', label: 'Names only', pageSize: 0 },
] as const

export function MediaGallery<T extends DisplayFile>({ files, onOpen, onFavorite, renderThumbnail, renderToolbar, busy, flat = false, selection, albumLayouts = false, showEmptyLayout = false, loadOlderPhotos }: {
  files: T[]
  onOpen: (file: T) => void
  onFavorite: (file: T) => void
  renderThumbnail?: (file: T) => ReactNode
  renderToolbar?: (layoutControl: ReactNode) => ReactNode
  busy: boolean
  flat?: boolean
  selection?: ReadonlySet<string>
  albumLayouts?: boolean
  showEmptyLayout?: boolean
  loadOlderPhotos?: (through: number) => Promise<number>
}) {
  const [layout, setLayout] = useState<(typeof photoLayouts)[number]>(photoLayouts[0])
  const [layoutOpen, setLayoutOpen] = useState(false)
  const layoutControl = useRef<HTMLDivElement>(null)
  const layoutButton = useRef<HTMLButtonElement>(null)
  const layoutId = useId()
  const [page, setPage] = useState(0)
  const photos = albumLayouts ? files.filter(file => fileKind(file) === 'image') : []
  const alternateLayout = photos.length > 0 && layout.id !== 'timeline'
  const lastPage = layout.pageSize ? Math.max(0, Math.ceil(photos.length / layout.pageSize) - 1) : 0
  const currentPage = Math.min(page, lastPage)
  const start = currentPage * layout.pageSize
  const shownPhotos = layout.pageSize ? photos.slice(start, start + layout.pageSize) : photos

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
  for (const file of files) {
    if (alternateLayout && fileKind(file) === 'image') continue
    const key = flat ? 0 : dayStart(file.addedAt)
    const group = groups.get(key)
    if (group) group.push(file)
    else groups.set(key, [file])
  }
  const today = dayStart(Date.now())
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)

  async function showNextPage() {
    const nextPage = currentPage + 1
    const end = (nextPage + 1) * layout.pageSize
    const available = loadOlderPhotos && photos.length < end ? await loadOlderPhotos(end) : photos.length
    if (available > nextPage * layout.pageSize) setPage(nextPage)
  }

  function renderTile(file: T, namesOnly = false) {
    const video = fileKind(file) === 'video'
    return <article className={`media-tile${video ? ' video-tile' : ''}`} key={file.id}>
      <button className="media-open" onClick={() => onOpen(file)} aria-label={`${selection ? 'Select' : 'Open'} ${file.name}`}
        aria-pressed={selection?.has(file.id)} disabled={Boolean(selection) && busy} title={file.name}>
        {!namesOnly && (renderThumbnail ? renderThumbnail(file) : video ? <Film size={32} aria-hidden="true" />
          : 'content' in file ? <PhotoThumbnail file={file} /> : <ImageOff size={24} aria-hidden="true" />)}
        <span className="tile-name">{file.name}</span>
        {selection && <span className="saved-selection-mark" aria-hidden="true">{selection.has(file.id) ? '✓' : '○'}</span>}
      </button>
      {!selection && <button className={`tile-favorite${file.favorite ? ' is-favorite' : ''}`}
        aria-label={`Favorite ${file.name}`} aria-pressed={file.favorite}
        disabled={busy} onClick={() => onFavorite(file)}>
        <Heart size={18} aria-hidden="true" />
      </button>}
    </article>
  }

  const layoutPicker = albumLayouts && (photos.length > 0 || showEmptyLayout) && <div ref={layoutControl} className="album-photo-layout"
      onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setLayoutOpen(false) }}
      onKeyDown={event => {
        if (event.key === 'Escape' && layoutOpen) { event.stopPropagation(); closeLayout() }
      }}>
      <button ref={layoutButton} className="button" type="button" aria-expanded={layoutOpen} aria-controls={layoutId}
        onClick={() => setLayoutOpen(open => !open)}>
        Layout <span className="album-current-layout">{layout.label}</span><ChevronDown size={16} aria-hidden="true" />
      </button>
      <div id={layoutId} className="album-photo-options" role="group" aria-label="Image layout" hidden={!layoutOpen}>
        {photoLayouts.map(option => <button key={option.id} type="button" aria-pressed={layout.id === option.id} disabled={busy} onClick={() => {
          setLayout(option)
          setPage(0)
          closeLayout()
          if (option.pageSize >= 25 && photos.length < option.pageSize) void loadOlderPhotos?.(option.pageSize)
        }}>
          {option.label}{layout.id === option.id && <Check size={16} aria-hidden="true" />}
        </button>)}
      </div>
    </div>

  return <>
    {renderToolbar?.(layoutPicker)}
    {files.length > 0 && <div className="timeline">
    {!renderToolbar && layoutPicker}
    {alternateLayout && <section aria-label="Album images">
      <div className={`media-grid album-photo-grid album-photo-${layout.id}`}>
        {shownPhotos.map(file => renderTile(file, layout.id === 'names'))}
      </div>
      {layout.pageSize > 0 && (lastPage > 0 || loadOlderPhotos) && <nav className="album-photo-pages" aria-label="Photo pages">
        <button className="icon-button" type="button" aria-label="Previous photo page" disabled={busy || currentPage === 0} onClick={() => setPage(currentPage - 1)}>
          <ChevronLeft size={20} aria-hidden="true" />
        </button>
        <span aria-live="polite">Photos {start + 1}{shownPhotos.length > 1 ? `–${start + shownPhotos.length}` : ''} of {photos.length}{loadOlderPhotos ? ' loaded' : ''}</span>
        <button className="icon-button" type="button" aria-label="Next photo page" disabled={busy || (currentPage >= lastPage && !loadOlderPhotos)} onClick={() => void showNextPage()}>
          <ChevronRight size={20} aria-hidden="true" />
        </button>
      </nav>}
    </section>}
    {alternateLayout && groups.size > 0 && <h2 className="album-video-heading">Videos</h2>}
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
  </>
}

export function AlbumGrid({ folders, files, onOpen }: {
  folders: LibraryFolder[]
  files: LibraryFile[]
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
      const cover = covers.get(folder.id)
      const count = counts.get(folder.id) ?? 0
      return <button className="album" key={folder.id} onClick={() => onOpen(folder)}>
        <span className={`album-cover ${folder.color}`}>
          {cover ? <PhotoThumbnail key={cover.id} file={cover} /> : <Folder size={36} aria-hidden="true" />}
        </span>
        <strong>{folder.name}</strong>
        <span>{count} {count === 1 ? 'item' : 'items'}</span>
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
