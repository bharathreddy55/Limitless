import { useEffect, useRef, useState } from 'react'
import { Archive, Download } from 'lucide-react'
import { isNativeApp } from '../native-device'
import { DeviceFileActions, Modal, useObjectUrl } from '../components'
import { describeFailure } from './connection'
import { formatSize } from '../library'
import { createBatchDownload, type BatchTransfer, type DownloadedFile } from './batch-files'
import { createZip } from './create-zip'
import type { SavedFile, SavedSession } from './saved-client'

const archiveName = 'limitless-files.zip'
const pausedDownload = new DOMException('Download paused', 'AbortError')
type Format = 'zip' | 'originals'
type Result = { format: 'zip'; content: Blob } | { format: 'originals'; files: DownloadedFile[] }

function OriginalFile({ file, content }: DownloadedFile) {
  const url = useObjectUrl(isNativeApp ? undefined : content)
  return <li>
    <strong>{file.name}</strong>
    <p className="file-meta">{formatSize(content.size)} · Message #{file.messageId}</p>
    <div className="saved-actions">
      {isNativeApp ? <DeviceFileActions content={content} name={file.name} />
        : url && <a className="button" href={url} download={file.name} aria-label={`Save ${file.name}`}>Save file</a>}
    </div>
  </li>
}

export function BatchDownload({ files, session, disabled, zipOnly = false }: { files: SavedFile[]; session: SavedSession; disabled: boolean; zipOnly?: boolean }) {
  const transfer = useRef<AbortController | null>(null)
  const batch = useRef<BatchTransfer | null>(null)
  const [format, setFormat] = useState<Format>()
  const [result, setResult] = useState<Result>()
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [paused, setPaused] = useState(false)
  const [retained, setRetained] = useState(0)
  const archive = result?.format === 'zip' ? result.content : undefined
  const url = useObjectUrl(isNativeApp ? undefined : archive)

  useEffect(() => () => {
    transfer.current?.abort()
    transfer.current = null
    batch.current = null
  }, [])

  async function prepare(nextFormat: Format, job: BatchTransfer) {
    if (transfer.current) return
    const controller = new AbortController()
    transfer.current = controller
    batch.current = job
    setFormat(nextFormat)
    setError('')
    setPaused(false)
    setRetained(0)
    setResult(undefined)
    setStatus(nextFormat === 'zip' ? 'Preparing ZIP…' : 'Preparing original files…')
    let filename = ''
    try {
      const downloads = job.run(controller.signal, (file, index) => {
        filename = file.name
        setStatus(`Downloading ${index + 1} of ${job.count} · ${filename}`)
      })
      if (nextFormat === 'zip') {
        const content = await createZip(downloads, controller.signal)
        if (transfer.current === controller) setResult({ format: 'zip', content })
      } else {
        const originals: DownloadedFile[] = []
        for await (const item of downloads) originals.push(item)
        if (transfer.current === controller) setResult({ format: 'originals', files: originals })
      }
      if (transfer.current === controller) batch.current = null
    } catch (reason) {
      if (transfer.current === controller) {
        setRetained(job.completed)
        if (controller.signal.reason === pausedDownload) setPaused(true)
        else {
          const detail = describeFailure(reason, nextFormat === 'zip' ? 'Could not create the ZIP. Try again.'
            : 'Could not download the original files. Try again.', 'production')
          setError(filename ? `${filename} · ${detail}` : detail)
        }
      }
    } finally {
      if (transfer.current === controller) {
        transfer.current = null
        setStatus('')
      }
    }
  }

  function close() {
    transfer.current?.abort()
    transfer.current = null
    batch.current = null
    setFormat(undefined)
    setResult(undefined)
  }

  return <>
    <button className="button" disabled={disabled || !files.length} onClick={() => void prepare('zip', createBatchDownload(session, files))}>
      <Archive size={16} aria-hidden="true" /> {zipOnly ? 'Generate ZIP' : 'Download ZIP'}
    </button>
    {!zipOnly && <button className="button" disabled={disabled || !files.length} onClick={() => void prepare('originals', createBatchDownload(session, files))}>
      <Download size={16} aria-hidden="true" /> Download originals
    </button>}
    {format && <Modal title={format === 'zip' ? 'Download selected files' : 'Download original files'} onClose={close}>
      <div className="dialog-body">
        {status && <p className="file-meta" role="status">{status}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {(paused || retained > 0) && <p className="file-meta" role="status">
          {paused && 'Download paused. '}{retained} of {files.length} files retained for retry.
        </p>}
        {archive && <p className="file-meta" role="status">ZIP ready with {files.length} {files.length === 1 ? 'file' : 'files'}.</p>}
        {(status || error || paused || archive) && <div className="dialog-actions">
          {status && <button className="button" onClick={() => transfer.current?.abort(pausedDownload)}>Pause download</button>}
          {(status || error || paused) && <button className="button" onClick={close}>Cancel download</button>}
          {(error || paused) && <button className="button primary" onClick={() => {
            if (batch.current) void prepare(format, batch.current)
          }}>
            {paused ? 'Resume download' : 'Retry download'}
          </button>}
          {archive && (isNativeApp ? <DeviceFileActions content={archive} name={archiveName} />
            : url && <a className="button primary" href={url} download={archiveName}><Download size={16} /> Save ZIP</a>)}
        </div>}
        {result?.format === 'originals' && <>
          <p className="file-meta" role="status">{result.files.length} {result.files.length === 1 ? 'file' : 'files'} ready to save separately.</p>
          <ul className="saved-original-files">
            {result.files.map((item) => <OriginalFile key={item.file.id} {...item} />)}
          </ul>
        </>}
      </div>
    </Modal>}
  </>
}
