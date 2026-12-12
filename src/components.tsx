import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Archive, ChevronLeft, ChevronRight, Download, Ellipsis, File, FileImage, FileSpreadsheet, FileText, Film, FolderInput, Heart, ImageOff, Moon, RotateCw, Sun, Monitor, Trash2, X } from 'lucide-react'
import { deviceName, deviceSaveLabel, exportDeviceFile, isAndroidApp, isNativeApp } from './native-device'
import { canPreviewImage, fileKind, folderPaths, formatDate, formatSize, type DisplayFile, type Folder, type LibraryFile, type Theme } from './library'

const fileIcons = { image: FileImage, video: Film, pdf: FileText, sheet: FileSpreadsheet, text: FileText, other: File }

export function useObjectUrl(blob: Blob | undefined) {
  const [entry, setEntry] = useState<{ blob: Blob; url: string }>()
  useEffect(() => {
    if (!blob) return
    const url = URL.createObjectURL(blob)
    setEntry({ blob, url })
    return () => URL.revokeObjectURL(url)
  }, [blob])
  return entry && entry.blob === blob ? entry.url : undefined
}

export function FileBadge({ file }: { file: DisplayFile }) {
  const kind = fileKind(file)
  const Icon = fileIcons[kind]
  return <span className={`file-badge ${kind}`}><Icon size={19} aria-hidden="true" /></span>
}

export function PhotoThumbnail({ file }: { file: LibraryFile }) {
  const url = useObjectUrl(canPreviewImage(file) ? file.content : undefined)
  const [failed, setFailed] = useState(false)
  return url && !failed
    ? <img src={url} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
    : <ImageOff size={24} aria-hidden="true" />
}

export function DeviceFileActions({ content, name, disabled = false, openPdf = false }: { content: Blob; name: string; disabled?: boolean; openPdf?: boolean }) {
  const [working, setWorking] = useState(false)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)

  async function exportFile(action: 'save' | 'share' | 'open') {
    setWorking(true)
    setMessage('')
    setFailed(false)
    try {
      setMessage(await exportDeviceFile(content, name, action))
    } catch (error) {
      setFailed(true)
      setMessage(error instanceof Error ? error.message : `Could not export this file on ${deviceName}.`)
    } finally {
      setWorking(false)
    }
  }

  return <>
    {openPdf && <button className="button" disabled={disabled || working} onClick={() => void exportFile('open')}>Open PDF</button>}
    <button className="button primary" disabled={disabled || working} onClick={() => void exportFile('save')}><Download size={17} /> {deviceSaveLabel}</button>
    <button className="button" disabled={disabled || working} onClick={() => void exportFile('share')}>Share</button>
    {(working || message) && <p className={failed ? 'error' : 'file-meta'} role={failed ? 'alert' : 'status'}>{working ? 'Preparing file…' : message}</p>}
  </>
}

export function Modal({ title, children, onClose, wide = false, media = false, photoActions, onKeyDown }: {
  title: string
  children: ReactNode
  onClose: () => void
  wide?: boolean
  media?: boolean
  photoActions?: { panelId: string; open: boolean; onToggle: () => void; onRotate: () => void }
  onKeyDown?: (event: KeyboardEvent<HTMLDialogElement>) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    dialog.querySelector<HTMLElement>('[data-initial-focus]')?.focus()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} className={`dialog${wide ? ' wide' : ''}${media ? ' media-dialog' : ''}${photoActions ? ' photo-dialog' : ''}`} aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      onCancel={(event) => { event.preventDefault(); onClose() }}>
      <header className="dialog-header">
        <h2 id={titleId} className={photoActions ? 'sr-only' : undefined}>{title}</h2>
        {photoActions && <button className="icon-button" type="button" aria-label="Rotate clockwise 90 degrees" title="Rotate clockwise 90 degrees" onClick={photoActions.onRotate}>
          <RotateCw size={19} aria-hidden="true" />
        </button>}
        {photoActions && <button className="icon-button" type="button" aria-label="Photo actions" title="Photo actions"
          aria-expanded={photoActions.open} aria-controls={photoActions.panelId} onClick={photoActions.onToggle}>
          <Ellipsis size={22} aria-hidden="true" />
        </button>}
        <button className="icon-button" type="button" aria-label="Close dialog" onClick={onClose}><X size={20} aria-hidden="true" /></button>
      </header>
      {children}
    </dialog>
  )
}

export function FolderForm({ busy, error, onCreate, onClose, parentName }: {
  busy: boolean
  error: string
  onCreate: (name: string) => void
  onClose: () => void
  parentName?: string
}) {
  const [name, setName] = useState('')
  const fieldId = useId()
  return (
    <Modal title={parentName ? `New album in ${parentName}` : 'New album'} onClose={onClose}>
      <form className="dialog-body" onSubmit={(event) => { event.preventDefault(); onCreate(name.trim()) }}>
        <label htmlFor={fieldId}>Album name</label>
        <input data-initial-focus id={fieldId} value={name} placeholder="e.g. Photos" maxLength={64}
          onChange={(event) => setName(event.target.value)} />
        {error && <p role="alert" className="error">{error}</p>}
        <div className="dialog-actions">
          <button className="button" type="button" onClick={onClose}>Cancel</button>
          <button className="button primary" disabled={!name.trim() || busy}>Create album</button>
        </div>
      </form>
    </Modal>
  )
}

export function AlbumChangeDialog({ title, action, name, destinations, message, busy, error, onSave, onClose }: {
  title: string; action: string; name?: string; destinations?: { id: string; label: string }[];
  message?: string; busy: boolean; error: string; onSave: (value: string) => void; onClose: () => void
}) {
  const [value, setValue] = useState(name ?? '')
  const field = useId()
  const valid = destinations ? destinations.some(destination => destination.id === value) : Boolean(value.trim())
  return <Modal title={title} onClose={() => { if (!busy) onClose() }}>
    <form className="dialog-body" onSubmit={event => { event.preventDefault(); if (valid && !busy) onSave(value.trim()) }}>
      {message && <p>{message}</p>}
      <label htmlFor={field}>{destinations ? 'Destination album' : 'Album name'}</label>
      {destinations ? <select data-initial-focus id={field} value={value} onChange={event => setValue(event.target.value)} disabled={busy}>
        <option value="">Choose an album</option>
        {destinations.map(destination => <option key={destination.id} value={destination.id}>{destination.label}</option>)}
      </select> : <input data-initial-focus id={field} value={value} maxLength={64}
        onChange={event => setValue(event.target.value)} disabled={busy} />}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="button" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="button primary" disabled={!valid || busy}>{action}</button>
      </div>
    </form>
  </Modal>
}

export function ImageSelectionActions({ count, telegram, busy, onDelete, onMove, onDone, zip }: {
  count: number; telegram?: boolean; busy: boolean; onDelete: () => void; onMove: () => void; onDone: () => void; zip: ReactNode
}) {
  return <section className="image-selection-actions" aria-label="Selected images">
    <span role="status">{count} selected</span>
    <button className="button" type="button" disabled={busy || !count} onClick={onMove}>Move selected images</button>
    <button className="button danger" type="button" disabled={busy || !count} onClick={onDelete}>
      <Trash2 size={17} aria-hidden="true" /> {telegram ? 'Delete selection from Telegram' : 'Delete selected images'}
    </button>
    {zip}
    <button className="button" type="button" disabled={busy} onClick={onDone}>Done</button>
  </section>
}

export function DeleteImagesDialog({ names, telegram, busy, error, onConfirm, onClose }: {
  names: string[]; telegram?: boolean; busy: boolean; error: string; onConfirm: () => void; onClose: () => void
}) {
  const single = names.length === 1
  const label = single ? 'Delete image' : `Delete ${names.length} images`
  const action = telegram ? `${label} from Telegram` : label
  return <Modal title={action + '?'} onClose={onClose}>
    <div className="dialog-body">
      {single && <p className="image-delete-name">{names[0]}</p>}
      <p>{telegram
        ? 'This permanently deletes the selected image messages from their Telegram chat.'
        : 'This permanently deletes the selected copies from your local Limitless library.'}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button className="button" type="button" data-initial-focus disabled={busy} onClick={onClose}>Cancel</button>
        <button className="button danger" type="button" disabled={busy} onClick={onConfirm}>
          {action}
        </button>
      </div>
    </div>
  </Modal>
}

const themeOptions = [
  { id: 'system', label: 'System', icon: Monitor },
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
] as const

export function Settings({ theme, onTheme, onClose, busy, error }: {
  theme: Theme
  onTheme: (theme: Theme) => void
  onClose: () => void
  busy: boolean
  error: string
}) {
  return (
    <Modal title="Settings" onClose={onClose}>
      <div className="dialog-body">
        <fieldset className="theme-choices" disabled={busy}>
          <legend>Appearance</legend>
          {themeOptions.map(({ id, label, icon: Icon }) => (
            <label key={id}>
              <input type="radio" name="theme" value={id} checked={theme === id} onChange={() => onTheme(id)} />
              <Icon size={19} aria-hidden="true" />
              {label}
            </label>
          ))}
        </fieldset>
        <div className="settings-storage">
          <Archive size={20} aria-hidden="true" />
          <div><strong>Local storage</strong><p>Files and preferences are saved in this browser. Clearing site data removes this library.</p></div>
        </div>
        {error && <p role="alert" className="error">{error}</p>}
      </div>
    </Modal>
  )
}

export function PreviewArrows({ onPrevious, onNext, disabled, photo }: {
  onPrevious?: () => void
  onNext?: () => void
  disabled?: boolean
  photo?: boolean
}) {
  return <>
    {onPrevious && <button type="button" className="viewer-arrow previous" aria-label={photo ? 'Previous photo' : 'Previous item'}
      disabled={disabled} onClick={onPrevious}><ChevronLeft size={24} aria-hidden="true" /></button>}
    {onNext && <button type="button" className="viewer-arrow next" aria-label={photo ? 'Next photo' : 'Next item'}
      disabled={disabled} onClick={onNext}><ChevronRight size={24} aria-hidden="true" /></button>}
  </>
}

export function handlePreviewArrows(event: KeyboardEvent<HTMLDialogElement>, onPrevious?: () => void, onNext?: () => void) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
    (event.target instanceof HTMLElement && event.target.closest('input, select, textarea, video, [contenteditable]'))) return
  const open = event.key === 'ArrowLeft' ? onPrevious : event.key === 'ArrowRight' ? onNext : undefined
  if (open) {
    event.preventDefault()
    open()
  }
}

export function usePhotoRotations() {
  const [rotations, setRotations] = useState<ReadonlyMap<string, number>>(new Map())
  function rotate(id: string) {
    setRotations(current => new Map(current).set(id, ((current.get(id) ?? 0) + 1) % 4))
  }
  return { rotations, rotate }
}

export function PhotoFrame({ src, name, rotation, onError, children }: {
  src?: string
  name: string
  rotation: number
  onError: () => void
  children?: ReactNode
}) {
  const [loadedSrc, setLoadedSrc] = useState<string>()
  const ready = Boolean(src && loadedSrc === src)
  return <div className="photo-frame" aria-busy={!ready && !children}>
    {!ready && !children && <span className="photo-placeholder" aria-hidden="true" />}
    {src && <div className="photo-frame-viewport">
      <img className={ready ? 'photo-ready' : undefined} src={src} alt={name} data-rotation={rotation}
        onLoad={() => setLoadedSrc(src)} onError={onError} />
    </div>}
    {children}
  </div>
}

export function PhotoTimeline<T extends DisplayFile>({ photos, activeId, onOpen, thumbnail, disabled, onLoadOlder }: {
  photos: T[]
  activeId: string
  onOpen: (photo: T) => void
  thumbnail: (photo: T) => ReactNode
  disabled?: boolean
  onLoadOlder?: () => void
}) {
  const strip = useRef<HTMLDivElement>(null)
  const activeButton = useRef<HTMLButtonElement>(null)
  const index = photos.findIndex(photo => photo.id === activeId)

  useEffect(() => {
    const track = strip.current
    const button = activeButton.current
    if (!track || !button) return
    const viewport = track.getBoundingClientRect()
    const item = button.getBoundingClientRect()
    track.scrollLeft += (item.left + item.width / 2) - (viewport.left + viewport.width / 2)
  }, [activeId, index])

  if (index < 0) return null
  return <section className="photo-timeline" aria-label="Photo timeline">
    <div className="photo-timeline-header">
      <span>Photo {index + 1} of {photos.length} · {formatDate(photos[index].addedAt)}</span>
      {onLoadOlder && <button className="photo-timeline-more" type="button" disabled={disabled} onClick={onLoadOlder}>Load older photos</button>}
    </div>
    <div className="photo-timeline-strip" ref={strip}>
      {photos.map(photo => <button key={photo.id} type="button"
        ref={photo.id === activeId ? activeButton : undefined} aria-current={photo.id === activeId ? 'true' : undefined}
        aria-label={`View ${photo.name}`} title={`${photo.name} · ${formatDate(photo.addedAt)}`}
        disabled={disabled} onClick={() => { if (photo.id !== activeId) onOpen(photo) }}>
        {thumbnail(photo)}
      </button>)}
    </div>
  </section>
}

export function FileDetails({ file, folders, onMove, onRemove, onClose, onFavorite, onPrevious, onNext, photos, onOpenPhoto, rotation, onRotate, busy, error }: {
  file: LibraryFile
  folders: Folder[]
  onMove: (folderId: string | null) => void
  onRemove: () => void
  onClose: () => void
  onFavorite: () => void
  onPrevious?: () => void
  onNext?: () => void
  photos: LibraryFile[]
  onOpenPhoto: (photo: LibraryFile) => void
  rotation: number
  onRotate: () => void
  busy: boolean
  error: string
}) {
  const url = useObjectUrl(file.content)
  const [confirm, setConfirm] = useState(false)
  const [mediaFailed, setMediaFailed] = useState(false)
  const [actionsOpen, setActionsOpen] = useState(false)
  const actionsId = useId()
  const folderField = useId()
  const kind = fileKind(file)
  const media = kind === 'image' || kind === 'video'
  const canShowImage = kind === 'image' && canPreviewImage(file)

  function browse(event: KeyboardEvent<HTMLDialogElement>) {
    if (!confirm && !busy) handlePreviewArrows(event, onPrevious, onNext)
  }

  return (
    <Modal title={file.name} onClose={onClose} wide media={media} onKeyDown={browse}
      photoActions={kind === 'image' ? { panelId: actionsId, open: actionsOpen, onToggle: () => setActionsOpen(open => !open), onRotate } : undefined}>
      {kind === 'image' && <div className="photo-viewer">
        <div className="media-stage photo-stage">
          <PhotoFrame src={canShowImage && !mediaFailed ? url : undefined} name={file.name} rotation={rotation} onError={() => setMediaFailed(true)}>
            {(mediaFailed || !canShowImage) && <p>Preview unavailable. Download this file to open it.</p>}
          </PhotoFrame>
          <PreviewArrows onPrevious={onPrevious} onNext={onNext} disabled={confirm || busy} photo />
        </div>
        <PhotoTimeline photos={photos} activeId={file.id} onOpen={onOpenPhoto} disabled={confirm || busy}
          thumbnail={photo => <PhotoThumbnail file={photo} />} />
      </div>}
      {kind === 'video' && <div className="media-stage">
        {url && !mediaFailed && <video src={url} controls playsInline preload="metadata"
          aria-label={file.name} onError={() => setMediaFailed(true)} />}
        {mediaFailed && <p>Preview unavailable. Download this file to open it.</p>}
        <PreviewArrows onPrevious={onPrevious} onNext={onNext} disabled={confirm || busy} />
      </div>}
      <div id={actionsId} className="dialog-body" hidden={kind === 'image' && !actionsOpen}>
        {url && kind === 'pdf' && !isAndroidApp && (
          <object className="pdf-preview" data={url} type="application/pdf" aria-label={`Preview of ${file.name}`}>
            <p>PDF preview is unavailable in this browser. Use Download to open the file.</p>
          </object>
        )}
        {!media && kind !== 'pdf' && (
          <div className="preview unavailable"><FileBadge file={file} /><span>Download this file to open it.</span></div>
        )}
        <div className="detail-row">
          <p className="file-meta">{formatSize(file.content.size)} <span>·</span> Added {formatDate(file.addedAt)}</p>
          <div className="move-control">
            <label htmlFor={folderField}><FolderInput size={17} /> Album</label>
            <select id={folderField} value={file.folderId ?? ''} disabled={busy} onChange={(event) => onMove(event.target.value || null)}>
              <option value="">Unfiled</option>
              {[...folderPaths(folders)].map(([id, path]) => <option key={id} value={id}>{path}</option>)}
            </select>
          </div>
        </div>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="dialog-actions file-actions">
          {confirm ? (
            <>
              <span className="remove-text">{kind === 'image' ? 'Delete this image from your local library?' : 'Remove this file from your library?'}</span>
              <button className="button" onClick={() => setConfirm(false)} disabled={busy}>Cancel</button>
              <button className="button danger" onClick={onRemove} disabled={busy}>{kind === 'image' ? 'Confirm deletion' : 'Remove file'}</button>
            </>
          ) : (
            <>
              <button className="button quiet" onClick={() => setConfirm(true)} disabled={busy}><Trash2 size={17} /> {kind === 'image' ? 'Delete image' : 'Remove'}</button>
              <button className={file.favorite ? 'button is-favorite' : 'button'} onClick={onFavorite}
                aria-pressed={file.favorite} disabled={busy}><Heart size={17} /> Favorite</button>
              {isNativeApp ? <DeviceFileActions key={file.id} content={file.content} name={file.name} disabled={busy} openPdf={isAndroidApp && kind === 'pdf'} />
                : url && <a className="button primary" href={url} download={file.name}><Download size={17} /> Download</a>}
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}
