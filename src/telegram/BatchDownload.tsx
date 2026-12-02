import { useEffect, useRef, useState } from 'react'
import { Archive, Download } from 'lucide-react'
import { isAndroidApp } from '../android-device'
import { DeviceFileActions, Modal, useObjectUrl } from '../components'
import { describeFailure } from './connection'
import { formatSize } from '../library'
import { downloadSelectedFiles, type DownloadedFile } from './batch-files'
import { createTelegramZip } from './create-zip'
import type { SavedFile, SavedSession } from './saved-client'

const archiveName = 'limitless-files.zip'
type Format = 'zip' | 'originals'
type Result = { format: 'zip'; content: Blob } | { format: 'originals'; files: DownloadedFile[] }

function OriginalFile({ file, content }: DownloadedFile) {
  const url = useObjectUrl(isAndroidApp ? undefined : content)
  return <li>
    <strong>{file.name}</strong>
    <p className="file-meta">{formatSize(content.size)} · Message #{file.messageId}</p>
    <div className="saved-actions">
      {isAndroidApp ? <DeviceFileActions content={content} name={file.name} />
        : url && <a className="button" href={url} download={file.name} aria-label={`Save ${file.name}`}>Save file</a>}
    </div>
  </li>
}

export function BatchDownload({ files, session, disabled }: { files: SavedFile[]; session: SavedSession; disabled: boolean }) {
  const transfer = useRef<AbortController | null>(null)
  const [format, setFormat] = useState<Format>()
  const [result, setResult] = useState<Result>()
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const archive = result?.format === 'zip' ? result.content : undefined
  const url = useObjectUrl(isAndroidApp ? undefined : archive)

  useEffect(() => () => {
    transfer.current?.abort()
    transfer.current = null
  }, [])

  async function prepare(nextFormat: Format) {
    if (!files.length || transfer.current) return
    const controller = new AbortController()
    transfer.current = controller
    setFormat(nextFormat)
    setError('')
    setResult(undefined)
    setStatus(nextFormat === 'zip' ? 'Preparing ZIP…' : 'Preparing original files…')
    let filename = ''
    try {
      const downloads = downloadSelectedFiles(session, files, controller.signal, (index) => {
        filename = files[index].name
        setStatus(`Downloading ${index + 1} of ${files.length} · ${filename}`)
      })
      if (nextFormat === 'zip') {
        const content = await createTelegramZip(downloads, controller.signal)
        if (transfer.current === controller) setResult({ format: 'zip', content })
      } else {
        const originals: DownloadedFile[] = []
        for await (const item of downloads) originals.push(item)
        if (transfer.current === controller) setResult({ format: 'originals', files: originals })
      }
    } catch (reason) {
      if (transfer.current === controller) {
        const detail = describeFailure(reason, nextFormat === 'zip' ? 'Could not create the ZIP. Try again.'
          : 'Could not download the original files. Try again.', 'production')
        setError(filename ? `${filename} · ${detail}` : detail)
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
    setFormat(undefined)
    setResult(undefined)
  }

  return <>
    <button className="button" disabled={disabled || !files.length} onClick={() => void prepare('zip')}>
      <Archive size={16} aria-hidden="true" /> Download ZIP
    </button>
    <button className="button" disabled={disabled || !files.length} onClick={() => void prepare('originals')}>
      <Download size={16} aria-hidden="true" /> Download originals
    </button>
    {format && <Modal title={format === 'zip' ? 'Download selected files' : 'Download original files'} onClose={close}>
      <div className="dialog-body">
        {status && <p className="file-meta" role="status">{status}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {archive && <p className="file-meta" role="status">ZIP ready with {files.length} {files.length === 1 ? 'file' : 'files'}.</p>}
        {(status || error || archive) && <div className="dialog-actions">
          {status && <button className="button" onClick={close}>Cancel download</button>}
          {error && <button className="button primary" onClick={() => void prepare(format)}>
            {format === 'zip' ? 'Retry ZIP' : 'Retry download'}
          </button>}
          {archive && (isAndroidApp ? <DeviceFileActions content={archive} name={archiveName} />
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
