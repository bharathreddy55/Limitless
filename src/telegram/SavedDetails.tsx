import { useEffect, useId, useRef, useState } from 'react'
import { Download, FileImage, FolderInput, Heart, Trash2 } from 'lucide-react'
import { DeviceFileActions, FileBadge, Modal, PhotoFrame, PhotoTimeline, PreviewArrows, handlePreviewArrows, useObjectUrl } from '../components'
import { VideoHoverPreview } from '../Gallery'
import { exportDeviceFile, isAndroidApp, isNativeApp } from '../native-device'
import { sha256 } from '../checksum'
import { canPreviewImage, displaySize, fileKind, folderPaths, formatDate, formatSize, type Folder } from '../library'
import { describeFailure } from './connection'
import { downloadLimit, previewLimit, type ResumableDownload, type SavedFile, type SavedSession } from './saved-client'

const pausedDownload = new DOMException('Download paused', 'AbortError')

export function SavedVideoHover({ file, session }: { file: SavedFile; session: SavedSession }) {
  const [content, setContent] = useState<Blob>()
  useEffect(() => {
    if ((file.bytes ?? 0) > previewLimit) return
    const controller = new AbortController()
    void session.download(file, previewLimit, controller.signal).then(blob => {
      if (!controller.signal.aborted) setContent(blob)
    }).catch(() => {})
    return () => controller.abort()
  }, [file.media, file.id, session]) // A metadata edit does not change the video.
  return content && <VideoHoverPreview content={content} />
}

export function SavedThumbnail({ file, session }: { file: SavedFile; session: SavedSession }) {
  const anchor = useRef<HTMLSpanElement>(null)
  const [blob, setBlob] = useState<Blob>()
  const url = useObjectUrl(blob)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      void session.thumbnail(file, controller.signal).then((image) => {
        if (!controller.signal.aborted) setBlob(image)
      }).catch(() => {})
    }, { rootMargin: '80px' })
    if (anchor.current) observer.observe(anchor.current)
    return () => { observer.disconnect(); controller.abort() }
  }, [file.media, file.accountId, session]) // Album and favorite edits keep the same media.

  return <span ref={anchor} className="saved-thumb">
    {url && !failed ? <img src={url} alt="" loading="lazy" onError={() => setFailed(true)} />
      : <FileImage size={28} aria-hidden="true" />}
  </span>
}

function DownloadVerification({ content }: { content: Blob }) {
  const [comparison, setComparison] = useState<{ name: string; original: string; downloaded: string }>()
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')

  async function compare(original: File) {
    setComparison(undefined)
    setError('')
    if (original.size > downloadLimit) {
      setError('Choose an original file no larger than 100 MiB.')
      return
    }

    setChecking(true)
    try {
      const originalHash = await sha256(await original.arrayBuffer())
      const downloadedHash = await sha256(await content.arrayBuffer())
      setComparison({ name: original.name, original: originalHash, downloaded: downloadedHash })
    } catch {
      setError('Could not calculate both checksums. Choose the original file again.')
    } finally {
      setChecking(false)
    }
  }

  return <details className="saved-checksum">
    <summary>Verify download</summary>
    <p className="file-meta">Choose the original file to compare SHA-256 on this device.</p>
    <div className="saved-actions">
      <label className="button saved-file-input">Choose original file
        <input className="sr-only" type="file" disabled={checking} onChange={(event) => {
          const original = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (original) void compare(original)
        }} />
      </label>
      {checking && <span className="file-meta" role="status">Calculating SHA-256…</span>}
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {comparison && <div className="saved-checksum-result">
      <strong role="status">{comparison.original === comparison.downloaded ? 'SHA-256 checksums match.' : 'SHA-256 checksums differ.'}</strong>
      <p className="file-meta">Original SHA-256 ({comparison.name}) <code>{comparison.original}</code></p>
      <p className="file-meta">Downloaded SHA-256 <code>{comparison.downloaded}</code></p>
    </div>}
  </details>
}

export function SavedDetails({ file, session, folders, sourceName, onMove, onTags, onFavorite, onDelete, onClose, onPrevious, onNext,
  photos, onOpenPhoto, onLoadOlderPhotos, rotation, onRotate, navigationMessage, organizing, organizeError }: {
  file: SavedFile & { tags?: string[] }
  session: SavedSession
  folders: Folder[]
  sourceName: string
  onMove: (folderId: string | null) => void
  onTags: (tags: string) => void
  onFavorite: () => void
  onDelete: () => void
  onClose: () => void
  onPrevious?: () => void
  onNext?: () => void
  photos: SavedFile[]
  onOpenPhoto: (photo: SavedFile) => void
  onLoadOlderPhotos?: () => void
  rotation: number
  onRotate: () => void
  navigationMessage?: string
  organizing: boolean
  organizeError: string
}) {
  const transfer = useRef<AbortController | null>(null)
  const download = useRef<ResumableDownload | null>(null)
  const [blob, setBlob] = useState<Blob>()
  const [progress, setProgress] = useState<number>()
  const [active, setActive] = useState<'preview' | 'download'>()
  const [retainedBytes, setRetainedBytes] = useState(0)
  const [paused, setPaused] = useState(false)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(false)
  const kind = fileKind(file)
  const image = kind === 'image'
  const previewable = kind === 'video' || kind === 'pdf'
  const useAndroidPdfViewer = isAndroidApp && kind === 'pdf'
  const initialFile = useRef(file)
  const [actionsOpen, setActionsOpen] = useState(false)
  const actionsId = useId()
  const [photoRequest, setPhotoRequest] = useState({ attempt: 0, thumbnailOnly: false })
  const [photo, setPhoto] = useState<{ blob: Blob; original: boolean } | null>()
  const photoUrl = useObjectUrl(photo?.blob)
  const saveContent = blob ?? (photo?.original ? photo.blob : undefined)
  const url = useObjectUrl(blob) ?? (photo?.original ? photoUrl : undefined)
  const navigationDisabled = organizing || active === 'download' || retainedBytes > 0

  useEffect(() => {
    if (!image) return
    const controller = new AbortController()
    const current = initialFile.current
    void (async () => {
      if (!photoRequest.thumbnailOnly && canPreviewImage(current) && (current.bytes ?? 0) <= previewLimit) {
        const blob = await session.download(current, previewLimit, controller.signal).catch(() => undefined)
        if (controller.signal.aborted) return
        if (blob) { setPhoto({ blob, original: true }); return }
      }
      const thumbnail = await session.thumbnail(current, controller.signal).catch(() => undefined)
      if (!controller.signal.aborted) setPhoto(thumbnail ? { blob: thumbnail, original: false } : null)
    })()
    return () => controller.abort()
  }, [image, photoRequest, session])

  useEffect(() => () => {
    download.current = null
    transfer.current?.abort()
  }, [])

  async function getFile(forPreview: boolean) {
    if (transfer.current) return
    const controller = new AbortController()
    transfer.current = controller
    setError('')
    setPaused(false)
    setActive(forPreview ? 'preview' : 'download')
    setProgress(undefined)
    try {
      const onProgress = (done: number, total: number) => {
        if (Number.isFinite(total) && total > 0) setProgress(Math.min(100, Math.floor(100 * done / total)))
        if (!forPreview) setRetainedBytes(download.current?.received ?? 0)
      }
      const content = forPreview
        ? await session.download(file, previewLimit, controller.signal, onProgress)
        : await (download.current ??= session.createDownload(file)).run(controller.signal, onProgress)
      if (!controller.signal.aborted) {
        download.current = null
        setRetainedBytes(0)
        setPreview(forPreview && !useAndroidPdfViewer)
        setBlob(content)
        if (forPreview && useAndroidPdfViewer) {
          await exportDeviceFile(content, file.name, 'open').catch(reason => {
            setError(reason instanceof Error ? reason.message : 'Android could not open this PDF.')
          })
        }
      }
    } catch (reason) {
      if (controller.signal.aborted) {
        if (controller.signal.reason === pausedDownload) setPaused(true)
        else {
          download.current = null
          setError('Download cancelled.')
        }
      } else {
        setError(describeFailure(reason, 'Could not download this file. Try again.', 'production'))
      }
      setRetainedBytes(download.current?.received ?? 0)
    } finally {
      transfer.current = null
      setActive(undefined)
    }
  }

  return <Modal title={file.name} onClose={onClose} wide media={image || (preview && kind === 'video')}
    onKeyDown={image && !navigationDisabled ? event => handlePreviewArrows(event, onPrevious, onNext) : undefined}
    photoActions={image ? { panelId: actionsId, open: actionsOpen, onToggle: () => setActionsOpen(open => !open), onRotate } : undefined}>
    {image && <div className="photo-viewer">
      <div className="media-stage photo-stage">
        <PhotoFrame src={photoUrl} name={file.name} rotation={rotation} onError={() => {
          if (photo?.original) {
            setPhoto(undefined)
            setPhotoRequest(request => ({ ...request, thumbnailOnly: true }))
          } else setPhoto(null)
        }}>
          {photo === null && <div className="photo-preview-status">
            <p role="status">Preview unavailable. You can download the original from Photo actions.</p>
            <button className="button" type="button" onClick={() => {
              setPhoto(undefined)
              setPhotoRequest(request => ({ ...request, attempt: request.attempt + 1 }))
            }}>Retry preview</button>
          </div>}
        </PhotoFrame>
        <PreviewArrows onPrevious={onPrevious} onNext={onNext} disabled={navigationDisabled} photo />
        {navigationMessage && <p className="photo-navigation-message" role="status">{navigationMessage}</p>}
      </div>
      <PhotoTimeline photos={photos} activeId={file.id} onOpen={onOpenPhoto} onLoadOlder={onLoadOlderPhotos}
        disabled={navigationDisabled} thumbnail={photo => <SavedThumbnail file={photo} session={session} />} />
    </div>}
    {preview && url && kind === 'video' && <div className="media-stage"><video src={url} controls playsInline aria-label={file.name} /></div>}
    <div id={actionsId} className="dialog-body" hidden={image && !actionsOpen}>
      {preview && url && kind === 'pdf' && <object className="pdf-preview" data={url} type="application/pdf" aria-label={file.name}>
        <p>PDF preview is unavailable. Save the file to open it locally.</p>
      </object>}
      <div className="detail-row"><FileBadge file={file} />
        <p className="file-meta">{sourceName} #{file.messageId} · {displaySize(file)} · {formatDate(file.addedAt)}</p>
      </div>
      <label className="move-control"><FolderInput size={17} aria-hidden="true" /> Album in Limitless
        <select disabled={organizing} value={file.folderId ?? ''} onChange={(event) => onMove(event.currentTarget.value || null)}>
          <option value="">No album</option>
          {[...folderPaths(folders)].map(([id, path]) => <option key={id} value={id}>{path}</option>)}
        </select>
      </label>
      <p className="file-meta">Album changes apply in Limitless. The Telegram message stays in its original chat.</p>
      <form className="saved-inline-form" onSubmit={(event) => {
        event.preventDefault()
        onTags(String(new FormData(event.currentTarget).get('tags') ?? ''))
      }}>
        <label>Tags<input key={file.tags?.join(',')} name="tags" defaultValue={file.tags?.join(', ')} placeholder="Separate tags with commas" disabled={organizing} /></label>
        <button className="button" disabled={organizing}>Save tags</button>
      </form>
      {active && <div className="saved-progress">
        <progress aria-label="Download progress" max={100} value={progress} />
        {active === 'download' && <button className="button" disabled={!retainedBytes}
          onClick={() => transfer.current?.abort(pausedDownload)}>Pause download</button>}
        <button className="button" onClick={() => transfer.current?.abort()}>Cancel download</button>
      </div>}
      {!active && retainedBytes > 0 && <div className="saved-actions">
        <p className="file-meta" role="status">{paused && 'Download paused. '}{formatSize(retainedBytes)} ready to resume.</p>
        <button className="button" onClick={() => {
          download.current = null
          setRetainedBytes(0)
          setPaused(false)
          setError('')
        }}>Discard partial download</button>
      </div>}
      {error && <p className="error" role="alert">{error}</p>}
      {organizeError && <p className="error" role="alert">{organizeError}</p>}
      <div className="dialog-actions">
        {image && <button className="button quiet" type="button" disabled={organizing || Boolean(active)} onClick={onDelete}>
          <Trash2 size={17} aria-hidden="true" /> Delete image from Telegram
        </button>}
        {image && <button className={file.favorite ? 'button is-favorite' : 'button'} type="button" onClick={onFavorite} aria-pressed={file.favorite} disabled={organizing}>
          <Heart size={17} aria-hidden="true" /> Favorite
        </button>}
        {file.source?.channelId && <a className="button" href={`https://t.me/c/${file.source.channelId}/${file.messageId}`}
          target="_blank" rel="noreferrer">Open in Telegram</a>}
        {previewable && !preview && !(useAndroidPdfViewer && saveContent) && <button className="button" disabled={Boolean(active) || retainedBytes > 0 || (file.bytes ?? 0) > previewLimit} onClick={() => void getFile(true)}>{useAndroidPdfViewer ? 'Open PDF' : 'Preview'}</button>}
        {isNativeApp && saveContent ? <DeviceFileActions content={saveContent} name={file.name} disabled={Boolean(active)} openPdf={useAndroidPdfViewer} />
          : url ? <a className="button primary" href={url} download={file.name}><Download size={17} /> Save file</a>
          : <button className="button primary" disabled={Boolean(active) || (file.bytes ?? 0) > downloadLimit} onClick={() => void getFile(false)}>
            <Download size={17} /> {retainedBytes > 0 && !active ? 'Resume download' : 'Download'}
          </button>}
      </div>
      {saveContent && !active && <DownloadVerification content={saveContent} />}
      {(file.bytes ?? 0) > downloadLimit && <p className="file-meta">This file is larger than 100 MiB. Download it in Telegram.</p>}
    </div>
  </Modal>
}
