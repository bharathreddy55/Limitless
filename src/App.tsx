import { lazy, Suspense, useEffect, useRef, useState, type DragEvent } from 'react'
import { Album, ArrowLeft, ChevronDown, Files, HardDrive, Heart, Image, Images, Infinity, Plus, Search, Send, Settings as SettingsIcon, Upload, X } from 'lucide-react'
import { AlbumChangeDialog, DeleteImagesDialog, FileDetails, FolderForm, ImageSelectionActions, Settings, usePhotoRotations } from './components'
import { AlbumGrid, FileList, MediaGallery } from './Gallery'
import { WorkspaceBoundary } from './telegram/WorkspaceBoundary'
import { LocalImageZip } from './LocalImageZip'
import { LockedAlbum, useAlbumLocks } from './AlbumLock'
import { fileKind, folderPaths, formatSize, isMedia, makeFolder, type Library, type LibraryFile, type Theme } from './library'
import { addFiles, addFolder, albumEditError, editFolder, loadLibrary, loadLocalFiles, moveLocalFiles, putFile, putTheme, removeFile, removeFiles } from './storage'

const SavedMessages = lazy(() => import('./telegram/TabWorkspace'))

const destinations = [
  { id: 'gallery', name: 'Gallery', icon: Images },
  { id: 'albums', name: 'Albums', icon: Album },
  { id: 'files', name: 'Files', icon: Files },
  { id: 'favorites', name: 'Favorites', icon: Heart },
] as const

const sortOptions = [
  { id: 'latest', label: 'Newest first' },
  { id: 'name', label: 'Name A–Z' },
  { id: 'size', label: 'Largest first' },
] as const

type Destination = typeof destinations[number]['id']
type Sort = typeof sortOptions[number]['id']
type Dialog = { kind: 'folder' | 'settings' | 'rename-album' | 'move-album' | 'move-images' } | { kind: 'file'; id: string }

const fileNameOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const countLabel = (count: number, label: string) => `${count} ${label}${count === 1 ? '' : 's'}`

export function App() {
  const { rotations, rotate } = usePhotoRotations()
  const albumLocks = useAlbumLocks('local')
  const [library, setLibrary] = useState<Library | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [destination, setDestination] = useState<Destination>('gallery')
  const [albumId, setAlbumId] = useState<string | null>(null)
  const [imageSelection, setImageSelection] = useState<Set<string>>()
  const [imagesToDelete, setImagesToDelete] = useState<LibraryFile[]>()
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<Sort>('latest')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [showTelegram, setShowTelegram] = useState(true)
  const [localState, setLocalState] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle')
  const fileInput = useRef<HTMLInputElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)
  const pendingWrite = useRef(false)
  const theme = library?.theme ?? 'system'

  useEffect(() => {
    let active = true
    loadLibrary().then((value) => { if (active) setLibrary(value) })
      .catch(() => { if (active) setLoadError(true) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [showTelegram, destination, albumId])

  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !showTelegram && !dialog && searchInput.current) {
        event.preventDefault()
        searchInput.current.focus()
        searchInput.current.select()
      }
    }
    window.addEventListener('keydown', focusSearch)
    return () => window.removeEventListener('keydown', focusSearch)
  }, [dialog, showTelegram])

  async function save(work: () => Promise<void>, fallback: string) {
    if (pendingWrite.current) return
    pendingWrite.current = true
    setError('')
    setFeedback('')
    setBusy(true)
    try {
      await work()
    } catch (reason) {
      setError(reason instanceof DOMException && reason.name === 'QuotaExceededError'
        ? 'This browser is out of storage. Free up space, then try again.'
        : fallback)
    } finally {
      pendingWrite.current = false
      setBusy(false)
    }
  }

  function localAlbumKeys(id: string | null) {
    const keys = new Set<string>()
    while (id && !keys.has(id)) {
      keys.add(id)
      id = library?.folders.find(folder => folder.id === id)?.parentId ?? null
    }
    return [...keys].reverse()
  }

  function navigate(next: Destination, folder: string | null = null) {
    const keys = localAlbumKeys(folder)
    albumLocks.request(keys, () => {
      albumLocks.clear(keys)
      setDestination(next)
      setAlbumId(folder)
      setImageSelection(undefined)
      setSearch('')
      setError('')
      setFeedback('')
    })
  }

  function showDialog(next: Dialog) {
    setError('')
    setDialog(next)
  }

  function closeDialog() {
    setDialog(null)
    setError('')
  }

  function importFiles(selected: File[]) {
    if (!selected.length) return
    const addedAt = Date.now()
    const imports = selected.map((file): LibraryFile => ({
      id: crypto.randomUUID(), name: file.name, content: file, folderId: albumId, favorite: false, addedAt,
    }))
    void save(async () => {
      await addFiles(imports)
      setLibrary((current) => current && { ...current, files: [...imports, ...current.files] })
      if (!albumId) navigate(imports.every(isMedia) ? 'gallery' : 'files')
      else setSearch('')
      setFeedback(`Imported ${countLabel(imports.length, 'file')}.`)
    }, 'Could not import the selected files. Try again.')
  }

  function createFolder(name: string) {
    if (!library || !name) return
    const folder = makeFolder(name, library.folders.length, albumId)
    void save(async () => {
      if (!await addFolder(folder)) {
        setError('An album with that name already exists here.')
        return
      }
      setLibrary((current) => current && { ...current, folders: [...current.folders, folder] })
      closeDialog()
      navigate('albums', folder.id)
    }, 'Could not create this album. Try again.')
  }

  function updateFile(file: LibraryFile) {
    void save(async () => {
      await putFile(file)
      setLibrary((current) => current && { ...current, files: current.files.map((item) => item.id === file.id ? file : item) })
    }, 'Could not update this file. Try again.')
  }

  function changeAlbum(id: string, name: string, parentId: string | null) {
    void save(async () => {
      const updated = await editFolder(id, parentId, name)
      setLibrary(current => current && { ...current, folders: current.folders.map(folder => folder.id === id ? updated : folder) })
      closeDialog()
      setFeedback('Album updated.')
    }, 'Could not update this album.')
  }

  function moveImages(selected: LibraryFile[], folderId: string) {
    if (!library?.folders.some(folder => folder.id === folderId) || !selected.length) return
    void save(async () => {
      const updates = await moveLocalFiles(selected.map(file => file.id), folderId)
      setLibrary(current => current && { ...current, files: current.files.map(file => updates.get(file.id) ?? file) })
      setImageSelection(undefined)
      closeDialog()
      setFeedback(`Moved ${countLabel(updates.size, 'image')}.`)
    }, 'Could not move the selected images.')
  }

  function deleteFile(file: LibraryFile) {
    void save(async () => {
      await removeFile(file.id)
      setLibrary((current) => current && { ...current, files: current.files.filter((item) => item.id !== file.id) })
      closeDialog()
      setFeedback(`Removed ${file.name}.`)
    }, 'Could not remove this file. Try again.')
  }

  function deleteLocalImages() {
    if (!imagesToDelete?.length) return
    const ids = new Set(imagesToDelete.map(file => file.id))
    void save(async () => {
      await removeFiles([...ids])
      setLibrary(current => current && { ...current, files: current.files.filter(file => !ids.has(file.id)) })
      setImagesToDelete(undefined)
      setImageSelection(undefined)
      setFeedback(`Deleted ${countLabel(ids.size, 'image')}.`)
    }, 'Could not delete the selected images. Try again.')
  }

  function changeTheme(next: Theme) {
    void save(async () => {
      await putTheme(next)
      setLibrary((current) => current && { ...current, theme: next })
    }, 'Could not save this theme. Try again.')
  }

  function hasFiles(event: DragEvent) {
    return event.dataTransfer.types.includes('Files')
  }

  async function openLocal() {
    setShowTelegram(false)
    if (localState === 'ready' || localState === 'loading') return
    setLocalState('loading')
    try {
      const files = await loadLocalFiles()
      setLibrary(current => current && { ...current, files })
      setLocalState('ready')
    } catch {
      setLocalState('failed')
    }
  }

  if (!library) {
    return <main className="loading">
      <span className="brand-icon"><Infinity size={23} /></span>
      {loadError
        ? <><h1>Couldn’t open your library</h1><p>Check that browser storage is available, then reload.</p>
          <button className="button primary" onClick={() => window.location.reload()}>Reload library</button></>
        : <p role="status">Opening your library…</p>}
    </main>
  }

  const { files, folders } = library
  const term = search.trim().toLocaleLowerCase()
  const album = folders.find((folder) => folder.id === albumId)
  const currentLocks = localAlbumKeys(albumId)
  if (albumLocks.blocked(currentLocks)) return <>
    <LockedAlbum onUnlock={() => albumLocks.request(currentLocks, () => {})} onBack={() => navigate('albums')} />
    {albumLocks.dialog}
  </>
  const parent = folders.find((folder) => folder.id === album?.parentId)
  const childAlbums = folders.filter((folder) => (folder.parentId ?? null) === albumId)
  const fileAccessible = (file: LibraryFile) => album && !term && file.folderId === album.id
    || !albumLocks.has(localAlbumKeys(file.folderId))
  const activeFile = dialog?.kind === 'file' ? files.find((file) => file.id === dialog.id && fileAccessible(file)) : undefined
  const albumIndex = !term && destination === 'albums' && !album
  const timelineView = !term && destination !== 'files'
  const title = term ? 'Search results' : album?.name ?? destinations.find(({ id }) => id === destination)?.name
  const visibleFiles = files.filter((file) => {
    if (!fileAccessible(file)) return false
    if (term) return file.name.toLocaleLowerCase().includes(term)
    if (destination === 'gallery') return isMedia(file)
    if (destination === 'favorites') return file.favorite
    if (album) return file.folderId === album.id
    return true
  })
  visibleFiles.sort((a, b) => {
    if (!timelineView && sort === 'size') return b.content.size - a.content.size || fileNameOrder.compare(a.name, b.name)
    if (!timelineView && sort === 'name') return fileNameOrder.compare(a.name, b.name)
    return b.addedAt - a.addedAt || fileNameOrder.compare(a.name, b.name)
  })
  const showMedia = timelineView || Boolean(term)
  const activeImageSelection = album && !term ? imageSelection : undefined
  const photos = visibleFiles.filter(file => fileKind(file) === 'image')
  const selectedImages = activeImageSelection ? photos.filter(file => activeImageSelection.has(file.id)) : []
  const media = activeImageSelection ? photos : showMedia ? visibleFiles.filter(isMedia) : []
  const documents = activeImageSelection ? [] : showMedia ? visibleFiles.filter((file) => !isMedia(file)) : visibleFiles
  const previewItems = activeFile && fileKind(activeFile) === 'image'
    ? photos : media
  const previewIndex = activeFile ? previewItems.findIndex(file => file.id === activeFile.id) : -1
  const previous = previewIndex > 0 ? previewItems[previewIndex - 1] : undefined
  const next = previewIndex >= 0 ? previewItems[previewIndex + 1] : undefined
  const openFile = (file: LibraryFile) => {
    if (!activeImageSelection) { showDialog({ kind: 'file', id: file.id }); return }
    const next = new Set(activeImageSelection)
    if (next.has(file.id)) next.delete(file.id)
    else next.add(file.id)
    setImageSelection(next)
  }
  const favorite = (file: LibraryFile) => updateFile({ ...file, favorite: !file.favorite })
  const totalBytes = files.reduce((sum, file) => sum + file.content.size, 0)

  return (
    <>
    <div hidden={!showTelegram}>
      {showTelegram && error && <p className="error banner" role="alert">{error}</p>}
      <WorkspaceBoundary onBack={openLocal}>
      <Suspense fallback={<p className="loading" role="status">Opening Limitless…</p>}>
        <SavedMessages theme={theme} onTheme={changeTheme} themePending={busy || !library} onBack={openLocal} />
      </Suspense>
      </WorkspaceBoundary>
    </div>
    <div hidden={showTelegram}>
    {localState !== 'ready' ? <main className="loading">
      {localState === 'failed' ? <><p role="alert">Couldn’t load the files on this device.</p>
        <button className="button primary" onClick={openLocal}>Retry local library</button>
        <button className="button" onClick={() => { albumLocks.clear(); setShowTelegram(true) }}>Telegram</button></>
        : <p role="status">Opening your local library…</p>}
    </main> : <>
    <div className="shell" onDragEnter={(event) => {
      if (hasFiles(event)) { event.preventDefault(); dragDepth.current++; setDragging(!pendingWrite.current && !dialog) }
    }} onDragOver={(event) => {
      if (hasFiles(event)) {
        event.preventDefault()
        event.dataTransfer.dropEffect = pendingWrite.current || dialog ? 'none' : 'copy'
      }
    }} onDragLeave={(event) => {
      if (!hasFiles(event)) return
      dragDepth.current = Math.max(0, dragDepth.current - 1)
      if (!dragDepth.current) setDragging(false)
    }} onDrop={(event) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      dragDepth.current = 0
      setDragging(false)
      if (!dialog) importFiles(Array.from(event.dataTransfer.files))
    }}>
      <header className="topbar">
        <button className="brand" onClick={() => navigate('gallery')}>
          <span className="brand-icon"><Infinity size={23} strokeWidth={2.3} aria-hidden="true" /></span>
          <span>Limitless</span>
        </button>
        <div className="search">
          <Search size={21} aria-hidden="true" />
          <input ref={searchInput} type="search" placeholder="Search your library" aria-label="Search your library"
            value={search} onChange={(event) => setSearch(event.target.value)} />
          {search
            ? <button className="icon-button" aria-label="Clear search" onClick={() => { setSearch(''); searchInput.current?.focus() }}><X size={17} /></button>
            : <kbd aria-hidden="true">Ctrl K</kbd>}
        </div>
        <div className="top-actions">
          <button className="button telegram-entry" aria-label="Telegram" onClick={() => { albumLocks.clear(); setShowTelegram(true) }}>
            <Send size={17} aria-hidden="true" /> <span>Telegram</span>
          </button>
          <button className="button primary import-entry" aria-label="Import" disabled={busy} onClick={() => fileInput.current?.click()}><Upload size={17} aria-hidden="true" /> <span>Import</span></button>
          <button className="icon-button settings-button" aria-label="Settings" onClick={() => showDialog({ kind: 'settings' })}><SettingsIcon size={21} /></button>
          <input ref={fileInput} type="file" multiple hidden onChange={(event) => {
            importFiles(Array.from(event.currentTarget.files ?? []))
            event.currentTarget.value = ''
          }} />
        </div>
      </header>
      <aside className="sidebar">
        <nav aria-label="Library navigation">
          <p className="nav-heading" aria-hidden="true">Local library</p>
          {destinations.map(({ id, name, icon: Icon }) => (
            <button key={id} className="nav-link" aria-current={!term && destination === id ? 'page' : undefined} onClick={() => navigate(id)}>
              <span className="nav-icon"><Icon size={21} aria-hidden="true" /></span> <span>{name}</span>
            </button>
          ))}
        </nav>
        <div className="local-card"><HardDrive size={19} aria-hidden="true" />
          <div><strong>On this device</strong><span>{formatSize(totalBytes)} stored</span></div>
        </div>
      </aside>
      <main className="main">
        {album && !term && <button className="back-link" onClick={() => navigate('albums', parent?.id ?? null)}><ArrowLeft size={16} /> {parent?.name ?? 'All albums'}</button>}
        <div className="page-head local-page-head">
          <div>
            <h1>{title}</h1>
            <p>{albumIndex ? countLabel(childAlbums.length, 'album') : countLabel(visibleFiles.length, destination === 'gallery' && !term ? 'item' : 'file')}</p>
          </div>
          {albumIndex && <button className="button" onClick={() => showDialog({ kind: 'folder' })}><Plus size={18} /> New album</button>}
          {album && !term && <button className="button" onClick={() => showDialog({ kind: 'folder' })}><Plus size={18} /> New child album</button>}
          {album && !term && <>
            <button className="button" disabled={busy} onClick={() => showDialog({ kind: 'rename-album' })}>Rename album</button>
            <button className="button" disabled={busy} onClick={() => showDialog({ kind: 'move-album' })}>Move album</button>
            {albumLocks.controls(album.id, busy)}
          </>}
          {album && !term && !activeImageSelection && photos.length > 0 && <button className="button" type="button" disabled={busy}
            onClick={() => { setError(''); setImageSelection(new Set()) }}>Select images</button>}
          {!timelineView && <div className="sort-control">
            <select aria-label="Sort files" value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
              {sortOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
            <ChevronDown size={16} aria-hidden="true" />
          </div>}
        </div>

        {!dialog && !imagesToDelete && error && <p role="alert" className="error banner">{error}</p>}
        <p role="status" className={feedback ? 'feedback' : 'sr-only'}>{feedback}</p>
        {activeImageSelection && <ImageSelectionActions count={selectedImages.length} busy={busy}
          onMove={() => showDialog({ kind: 'move-images' })}
          onDelete={() => { setError(''); setImagesToDelete(selectedImages) }} onDone={() => setImageSelection(undefined)}
          zip={<LocalImageZip files={selectedImages} disabled={busy} />} />}

        {childAlbums.length > 0 && !term && destination === 'albums' && <AlbumGrid folders={childAlbums} files={files}
          locked={id => albumLocks.has(localAlbumKeys(id))} onOpen={(folder) => navigate('albums', folder.id)} />}
        {albumIndex && childAlbums.length === 0 && <div className="empty">
          <span className="empty-icon"><Album size={27} aria-hidden="true" /></span>
          <h2>No albums yet</h2>
          <p>Create an album to collect related files in one place.</p>
        </div>}
        {!albumIndex && (visibleFiles.length ? <>
          {media.length > 0 && <MediaGallery files={media} flat={Boolean(term) || destination === 'favorites'} busy={busy}
            selection={activeImageSelection} albumLayouts={Boolean(album && !term)} viewKey={album?.id} onOpen={openFile} onFavorite={favorite} />}
          {documents.length > 0 && <section className="documents">
            {media.length > 0 && <h2>Other files</h2>}
            <FileList files={documents} folders={folders} busy={busy} onOpen={openFile} onFavorite={favorite} />
          </section>}
        </> : (
          <div className="empty">
            <span className="empty-icon">{term ? <Search size={27} /> : destination === 'favorites' ? <Heart size={27} /> : <Image size={27} />}</span>
            <h2>{term ? 'No matching files' : destination === 'favorites' ? 'No favorites yet' : album ? 'No files in this album' : destination === 'gallery' ? 'Your gallery is empty' : 'No files yet'}</h2>
            <p>{term ? 'Try a different filename.' : destination === 'favorites' ? 'Use the heart on a file to keep it here.' : 'Import files from your device to get started.'}</p>
            {term ? <button className="button" onClick={() => setSearch('')}>Clear search</button>
              : destination !== 'favorites' && <button className="button primary" disabled={busy} onClick={() => fileInput.current?.click()}>Import files</button>}
          </div>
        ))}
      </main>

      {dragging && <div className="drop-overlay"><div><Upload size={32} /><strong>Drop files to import</strong><span>{album ? `Add to ${album.name}` : 'Add to your library'}</span></div></div>}
      {albumLocks.dialog}
      {dialog?.kind === 'folder' && <FolderForm parentName={album?.name} busy={busy} error={error} onCreate={createFolder} onClose={closeDialog} />}
      {album && dialog?.kind === 'rename-album' && <AlbumChangeDialog title="Rename album" action="Save name" name={album.name}
        busy={busy} error={error} onClose={closeDialog} onSave={name => {
          const invalid = albumEditError(folders, album.id, album.parentId ?? null, name)
          if (invalid) setError(invalid)
          else changeAlbum(album.id, name, album.parentId ?? null)
        }} />}
      {album && dialog?.kind === 'move-album' && <AlbumChangeDialog title="Move album" action="Move album" busy={busy} error={error}
        destinations={[{ id: 'root', label: 'All albums' }, ...[...folderPaths(folders)]
          .filter(([id]) => !albumEditError(folders, album.id, id, album.name))
          .map(([id, label]) => ({ id, label }))].filter(item => item.id !== (album.parentId ?? 'root'))}
        onClose={closeDialog} onSave={id => changeAlbum(album.id, album.name, id === 'root' ? null : id)} />}
      {dialog?.kind === 'move-images' && <AlbumChangeDialog title={`Move ${countLabel(selectedImages.length, 'image')}`} action="Move images"
        busy={busy} error={error} destinations={[...folderPaths(folders)].filter(([id]) => id !== albumId).map(([id, label]) => ({ id, label }))}
        onClose={closeDialog} onSave={id => moveImages(selectedImages, id)} />}
      {dialog?.kind === 'settings' && <Settings theme={theme} onTheme={changeTheme} onClose={closeDialog} busy={busy} error={error} />}
      {activeFile && <FileDetails key={activeFile.id} file={activeFile} folders={folders} busy={busy} error={error} onClose={closeDialog}
        photos={photos} onOpenPhoto={openFile}
        rotation={rotations.get(activeFile.id) ?? 0} onRotate={() => rotate(activeFile.id)}
        onMove={(folderId) => updateFile({ ...activeFile, folderId })} onRemove={() => deleteFile(activeFile)}
        onFavorite={() => favorite(activeFile)} onPrevious={previous && (() => openFile(previous))} onNext={next && (() => openFile(next))} />}
      {imagesToDelete && <DeleteImagesDialog names={imagesToDelete.map(file => file.name)} busy={busy} error={error} onConfirm={deleteLocalImages}
        onClose={() => { if (!pendingWrite.current) { setImagesToDelete(undefined); setError('') } }} />}
    </div>
    </>}
    </div>
    </>
  )
}
